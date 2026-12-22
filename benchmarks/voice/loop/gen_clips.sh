#!/bin/sh
# Makes clips/<voice>_<n>.wav with macOS `say` and ffmpeg. The clips are not in git. Hashes of the used set: FROZEN.sha256.
cd "$(dirname "$0")" && mkdir -p clips && T=$(mktemp -d) && i=0
while IFS= read -r p; do i=$((i+1)); for v in Aman Daniel Samantha; do say -v "$v" -o "$T/$v.aiff" "$p"
ffmpeg -loglevel error -y -i "$T/$v.aiff" -af "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse" -ar 48000 -ac 1 "clips/${v}_$i.wav" </dev/null; done; done <<'P'
What is on this page
Go to the pricing section
Click the compare plans button
How much does shipping cost
Tell me about the return policy
Summarize this page for me
P
# The spoken question of the "reader" part of run.mjs.
say -v Daniel -o "$T/r.aiff" "how long do I have to send something back" && ffmpeg -loglevel error -y -i "$T/r.aiff" -ar 48000 -ac 1 clips/reader_1.wav </dev/null
