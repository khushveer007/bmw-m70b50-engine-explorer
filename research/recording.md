# Cinematic demonstration

The silent recording presents the BMW M70B50 in five shots. The opening orbit shows the assembled engine. The crankshaft and valvetrain shots slow the master crank angle so the shared crankpins, pistons, valves and timing chain can be followed. The combustion shot spends more time near firing TDC in cylinder 1 and shows illustrative gas flow. The final shot reassembles the engine at the opening camera pose.

The recorder sets camera and crank positions for each of 300 frames. It captures the live Three.js view in Chromium at 1280 × 720 and encodes a 12.5-second, 24 fps H.264 MP4. It uses offline frame capture with SwiftShader and the application's cinematic depth-of-field option. Playback frame rate describes the encoded file. Interactive browser throughput is measured separately.

Reproduce the film with `node scripts/record.mjs` from the repository root after installing Playwright Chromium and FFmpeg with the libx264 encoder. Set `FFMPEG` to a custom executable path if needed. The recorder runs its own local Vite session on port 5194. Add `--sample` to capture three stills per shot in `qa/recording-samples/` for checking composition.

[Film](../qa/M70B50.mp4) · [Recorder](../scripts/record.mjs)
