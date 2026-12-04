import base64
import os
import subprocess
import time
import shutil
from playwright.sync_api import sync_playwright

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME_BIN = os.environ.get("CHROME_BIN", "")
FFMPEG_BIN = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
OUT_DIR = os.path.join(BASE_DIR, "deliverables")
EVAL_DIR = os.path.join(BASE_DIR, "evals")
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(EVAL_DIR, exist_ok=True)


def main():
    with sync_playwright() as p:
        launch_kwargs = {
            "headless": True,
            "args": [
                "--use-gl=angle",
                "--use-angle=metal",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
                "--autoplay-policy=no-user-gesture-required",
            ],
        }
        if CHROME_BIN and os.path.exists(CHROME_BIN):
            launch_kwargs["executable_path"] = CHROME_BIN
        browser = p.chromium.launch(**launch_kwargs)
        context = browser.new_context(viewport={"width": 1280, "height": 720})
        page = context.new_page()

        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

        page.goto("http://localhost:4173/", wait_until="networkidle")
        page.wait_for_function("() => window.__POPUP_ATLAS__ !== undefined", timeout=20000)
        time.sleep(1.5)

        # 1. Test WASD & Click-to-move interaction + verify FPS at 1280x720
        stats_init = page.evaluate("() => window.__POPUP_ATLAS__.getStats()")
        print("Initial stats (1280x720):", stats_init)

        # Hold W for 1.0s then click ground to verify both input modes
        page.keyboard.down("KeyW")
        time.sleep(1.0)
        page.keyboard.up("KeyW")
        stats_after_wasd = page.evaluate("() => window.__POPUP_ATLAS__.getStats()")
        print("After WASD W:", stats_after_wasd)

        # Click slightly right on canvas to verify click-to-move
        page.mouse.click(760, 390)
        time.sleep(1.2)
        stats_after_click = page.evaluate("() => window.__POPUP_ATLAS__.getStats()")
        print("After click:", stats_after_click)

        # Capture clean 1280x720 screenshot (HUD hidden for blind eval) & normal HUD screenshot
        page.evaluate("() => { window.__POPUP_ATLAS__.traveler.setPosition(0, 0.35); window.__POPUP_ATLAS__.tileManager.update(window.__POPUP_ATLAS__.traveler.getPosition(), 0.016); window.__POPUP_ATLAS__.stage.updateCamera(window.__POPUP_ATLAS__.traveler.getPosition(), 1.0); }")
        time.sleep(1.2)
        page.screenshot(path=os.path.join(EVAL_DIR, "impl_r5_with_hud_1280x720.png"))
        page.evaluate("() => window.__POPUP_ATLAS__.setHudVisible(false)")
        time.sleep(0.15)
        page.screenshot(path=os.path.join(EVAL_DIR, "impl_r5_1280x720.png"))
        page.evaluate("() => window.__POPUP_ATLAS__.setHudVisible(true)")

        # 2. Record 30.5-second live demo video with synchronized Web Audio
        print("Recording 30s live gameplay demo video...")
        webm_b64 = page.evaluate("() => window.__POPUP_ATLAS__.recordDemoVideo(30500)")
        stats_end = page.evaluate("() => window.__POPUP_ATLAS__.getStats()")
        print("End-of-walk stats (1280x720):", stats_end)
        print("Console/page errors:", errors)

        webm_path = os.path.join(OUT_DIR, "pop-up-atlas-demo-30s.webm")
        mp4_path = os.path.join(OUT_DIR, "pop-up-atlas-demo-30s.mp4")
        with open(webm_path, "wb") as f:
            f.write(base64.b64decode(webm_b64))
        print("Saved raw WebM:", webm_path, os.path.getsize(webm_path))

        browser.close()

    # Convert WebM -> clean H.264/AAC MP4 trimmed to 30.0s
    subprocess.run(
        [
            FFMPEG_BIN,
            "-y",
            "-i",
            webm_path,
            "-t",
            "30.0",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            mp4_path,
        ],
        check=True,
    )
    os.remove(webm_path)
    print("Saved final MP4:", mp4_path, os.path.getsize(mp4_path))


if __name__ == "__main__":
    main()
