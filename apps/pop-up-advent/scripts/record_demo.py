import base64
import math
import os
import re
import shutil
import struct
import subprocess
import time
import wave
from playwright.sync_api import sync_playwright

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME_BIN = os.environ.get("CHROME_BIN", "")
FFMPEG_BIN = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
FFPROBE_BIN = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"
OUT_DIR = os.path.join(BASE_DIR, "deliverables")
TMP_DIR = os.path.join(OUT_DIR, "_tmp_rec")


def check_audio_loudness(audio_path):
    if not os.path.exists(audio_path) or os.path.getsize(audio_path) < 512:
        return -999.0
    proc = subprocess.run(
        [FFMPEG_BIN, "-i", audio_path, "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True,
        text=True,
    )
    m = re.search(r"max_volume:\s*([-\d.]+)\s*dB", proc.stderr)
    return float(m.group(1)) if m else -999.0


def synthesize_fallback_wav(wav_path, duration_s, events):
    """Synthesizes crisp paper-fold bursts + music-box & sleigh-bell chimes at exact timestamps."""
    sr = 44100
    n_samples = int(sr * duration_s)
    buf = [0.0] * n_samples

    def add_fold(t0, gain=0.22):
        start = int(t0 * sr)
        length = int(0.18 * sr)
        seed = 12345
        for i in range(length):
            idx = start + i
            if idx >= n_samples:
                break
            seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
            white = (seed / 0x7FFFFFFF) - 1.0
            env = math.sin(min(1.0, i / (0.02 * sr)) * math.pi * 0.5) * math.exp(-i / (0.055 * sr))
            buf[idx] += white * env * gain

    def add_chime(t0, freq_hz, dur=0.72, gain=0.24):
        start = int(t0 * sr)
        length = int(dur * sr)
        for i in range(length):
            idx = start + i
            if idx >= n_samples:
                break
            t = i / sr
            env = (1.0 - math.exp(-t / 0.004)) * math.exp(-t / 0.24)
            tine = math.sin(2 * math.pi * freq_hz * t) + 0.25 * math.sin(2 * math.pi * freq_hz * 2.0 * t)
            fifth = 0.55 * math.sin(2 * math.pi * freq_hz * 1.5 * max(0.0, t - 0.055)) * (1 if t > 0.055 else 0) * math.exp(-max(0.0, t - 0.055) / 0.22)
            bell_env = math.exp(-t / 0.05)
            bell = 0.14 * bell_env * (math.sin(2 * math.pi * 2480 * t) + 0.6 * math.sin(2 * math.pi * 3690 * t))
            buf[idx] += (tine * env + fifth + bell) * gain

    def add_bell_pickup(t0):
        for idx, hz in enumerate([1046.5, 1318.5, 1567.98]):
            add_chime(t0 + idx * 0.075, hz, dur=0.45, gain=0.20)

    scale = {
        1: 659.25,
        2: 783.99,
        3: 880.0,
        4: 1046.5,
        5: 523.25,
        6: 587.33,
        7: 659.25,
        8: 783.99,
        9: 659.25,
        10: 783.99,
        11: 880.0,
        12: 1046.5,
        13: 523.25,
        14: 587.33,
    }
    for kind, t_ev, arg in events:
        if kind == "fold":
            add_fold(t_ev)
            add_chime(t_ev + 0.03, scale.get(arg, 783.99))
        elif kind == "bell":
            add_bell_pickup(t_ev)
        elif kind == "poke":
            add_fold(t_ev, gain=0.14)
            add_chime(t_ev + 0.01, scale.get(arg, 1046.5), dur=0.58, gain=0.22)

    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        frames = bytearray()
        for s in buf:
            v = max(-0.92, min(0.92, s))
            iv = int(v * 32767)
            frames.extend(struct.pack("<hh", iv, iv))
        wf.writeframes(bytes(frames))


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    if os.path.exists(TMP_DIR):
        shutil.rmtree(TMP_DIR)
    os.makedirs(TMP_DIR, exist_ok=True)

    demo_day = int(os.environ.get("ADVENT_DEMO_DAY", "14"))
    if demo_day == 13:
        hero_x, hero_z = 0.0, 0.0
        approach_x, approach_z = 0.0, -0.95
        stand_x, stand_z = -0.82, 0.68
        intro_count = 12
        walk_to_tile_s = 1.15
    else:
        demo_day = 14
        hero_x, hero_z = 2.0, 0.0
        approach_x, approach_z = 1.8, -0.95
        stand_x, stand_z = 1.18, 0.68
        intro_count = 13
        walk_to_tile_s = 1.45

    mp4_path = os.path.join(OUT_DIR, f"pop-up-advent-day{demo_day}.mp4")
    cover_path = os.path.join(OUT_DIR, f"pop-up-advent-day{demo_day}-cover.png")
    raw_audio_webm = os.path.join(TMP_DIR, "raw_audio.webm")
    fallback_wav = os.path.join(TMP_DIR, "fallback_audio.wav")

    errors = []
    audio_events = []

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
        context = browser.new_context(
            viewport={"width": 1280, "height": 720},
            record_video_dir=TMP_DIR,
            record_video_size={"width": 1280, "height": 720},
        )
        t_record_start = time.monotonic()
        page = context.new_page()

        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

        page.goto(os.environ.get("ADVENT_URL", "http://127.0.0.1:4173/"), wait_until="networkidle")
        page.wait_for_function("() => window.__POPUP_ADVENT__ !== undefined", timeout=20000)
        time.sleep(0.35)

        # Reset to clean Day 1-3 intro pop-up sequence and begin synchronized audio capture
        page.evaluate("() => localStorage.clear()")
        t_action_start = time.monotonic()
        trim_start_s = max(0.0, t_action_start - t_record_start)

        page.evaluate(
            f"""async () => {{
                await window.__POPUP_ADVENT__.startAudioCapture();
                window.__POPUP_ADVENT__.hud.resetBtn.click();
                if ({demo_day} === 13) {{
                    const tm = window.__POPUP_ADVENT__.tileManager;
                    tm._introQueue = tm._introQueue.filter((item) => item.day !== 13);
                }}
            }}"""
        )

        # Scheduled timestamps of intro fold+chimes (Day 1..12 or Day 1..13)
        for d in range(1, intro_count + 1):
            audio_events.append(("fold", 0.25 + (d - 1) * 0.22, d))

        # 0-3.2s: Overview establishing shot (intro days stand up, edge lights glow, snow falls, Today beacon pulses)
        time.sleep(3.2)

        # Switch to View: Follow, pick up Bell #2 (-1.0, -2.95) & glide toward hero tile
        page.click('[data-action="view"]')
        time.sleep(1.1)
        page.evaluate("() => window.__POPUP_ADVENT__.traveler.setClickTarget({ x: -1.0, z: -2.95 })")
        time.sleep(1.6)
        audio_events.append(("bell", time.monotonic() - t_action_start - 0.15, 2))
        page.evaluate(
            f"""() => {{
                window.__POPUP_ADVENT__.hud.hideNoteCard();
                window.__POPUP_ADVENT__.traveler.setClickTarget({{ x: {approach_x}, z: {approach_z} }});
            }}"""
        )
        time.sleep(walk_to_tile_s)

        # Click hero tile to pop open + show Note Card (keep traveler standing beside the diorama, not inside it)
        hero_pt = page.evaluate(
            f"() => window.__POPUP_ADVENT__.projectWorldToScreen({hero_x}, {hero_z}, 0.14)"
        )
        page.mouse.click(hero_pt["x"], hero_pt["y"])
        page.evaluate(f"() => window.__POPUP_ADVENT__.traveler.setClickTarget({{ x: {stand_x}, z: {stand_z} }})")
        audio_events.append(("fold", time.monotonic() - t_action_start, demo_day))
        time.sleep(2.0)

        # Slight zoom out & smooth drag orbit to showcase animated hero in crisp close-up
        page.mouse.move(640, 360)
        page.mouse.wheel(0, 175)
        time.sleep(0.25)
        page.mouse.move(640, 360)
        page.mouse.down()
        for step in range(1, 21):
            frac = step / 20.0
            page.mouse.move(640 - 70 * frac, 360 + 18 * frac)
            time.sleep(0.045)
        page.mouse.up()
        time.sleep(0.55)

        # Poke hero tile for particles & boost, keeping traveler beside the model, then capture 1280x720 cover
        poke_pt = page.evaluate(
            f"() => window.__POPUP_ADVENT__.projectWorldToScreen({hero_x}, {hero_z}, 0.22)"
        )
        page.mouse.click(poke_pt["x"], poke_pt["y"])
        page.evaluate(f"() => window.__POPUP_ADVENT__.traveler.setClickTarget({{ x: {stand_x}, z: {stand_z} }})")
        audio_events.append(("poke", time.monotonic() - t_action_start, demo_day))
        time.sleep(0.36)

        page.screenshot(path=cover_path)
        time.sleep(1.3)

        t_action_end = time.monotonic()
        total_duration_s = t_action_end - t_action_start

        stats = page.evaluate("() => window.__POPUP_ADVENT__.getStats()")
        audio_b64 = page.evaluate("() => window.__POPUP_ADVENT__.stopAudioCapture()")
        print("Demo stats at end:", stats)
        print("Console/page errors:", errors)

        if audio_b64:
            with open(raw_audio_webm, "wb") as f:
                f.write(base64.b64decode(audio_b64))

        video_path = page.video.path()
        context.close()
        browser.close()

    # Check whether headless Web Audio captured non-silent audio; otherwise use synced fallback WAV
    max_db = check_audio_loudness(raw_audio_webm)
    print(f"Captured Web Audio max_volume: {max_db:.1f} dB")
    if max_db > -55.0:
        audio_input = raw_audio_webm
    else:
        print("Headless Web Audio was silent/quiet; generating synced procedural paper+bell WAV track.")
        synthesize_fallback_wav(fallback_wav, total_duration_s, audio_events)
        audio_input = fallback_wav

    target_dur = min(13.5, max(11.0, total_duration_s))
    subprocess.run(
        [
            FFMPEG_BIN,
            "-y",
            "-ss",
            f"{trim_start_s:.3f}",
            "-i",
            video_path,
            "-i",
            audio_input,
            "-t",
            f"{target_dur:.3f}",
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-vf",
            "fps=30,scale=1280:720:flags=lanczos",
            "-c:v",
            "libx264",
            "-profile:v",
            "high",
            "-level",
            "4.1",
            "-preset",
            "medium",
            "-crf",
            "19",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-shortest",
            mp4_path,
        ],
        check=True,
    )

    shutil.rmtree(TMP_DIR, ignore_errors=True)
    size_mb = os.path.getsize(mp4_path) / (1024 * 1024)
    print(f"Saved MP4: {mp4_path} ({size_mb:.2f} MB)")
    print(f"Saved Cover: {cover_path}")


if __name__ == "__main__":
    main()
