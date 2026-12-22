# Turn-taking test: plan (written before the first run, 2026-12-22)
Models: Silero VAD (speech or not) and Smart Turn v3 int8 (is the turn finished). Both run in Chrome on WASM (CPU).
- Finished: the 300 synthetic commands of `benchmarks/misheard`, plus 200 ms of silence.
- Unfinished: the same commands cut at the quietest point between 35% and 70% of the speech, plus 200 ms of silence.
- Not speech: 30 noise clips at -40 dBFS, 30 at -30 dBFS, 30 with one 5 ms click. Speech in noise: 60 commands, noise 6 dB below.
Pass marks: at least 85% of finished turns accepted, at most 15% of unfinished turns accepted, 0 of 90 non-speech clips heard as speech,
at least 95% of speech in noise heard. Median cost of one Smart Turn check at most 100 ms.
Speech rule: 3 or more frames of 32 ms with probability above 0.5. Synthetic voices only.
Change before any result: the int8 file does not load in onnxruntime-web (no ConvInteger kernel). The q4 file (8 MB) is used.
