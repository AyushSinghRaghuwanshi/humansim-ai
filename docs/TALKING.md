# Talking to residents

At `http://127.0.0.1:5173/?chatdebug`, enable the local model with **L** and voices with **O** if needed. Approach a resident and hold **R** to speak. Release **R** to send. **E** starts a greeting. The subtitle panel shows what Whisper heard, the resident’s reply and the current turn state. If the transcript looks wrong, press **R** to replace the turn.

The opt-in **Voice timing** panel saves a local JSON file with key release, microphone RMS and sample rate, transcript, first model token, validated line, audio start and end, raw Ollama output and failures. Events share one monotonic clock per turn. Pair the releases and playback events within each turn to calculate the latency. A voice error or cancelled turn can lack an audio start or end. The panel keeps the most recent 40 turns and stores no microphone audio.

## Measurement status

| Stage | Real microphone turns | Release-to-audio latency |
| --- | ---: | --- |
| Instrumented baseline (`c117af5`) | 0 of 20 | Unmeasured |
| Revised dialogue | 0 of 20 | Unmeasured |

Whisper tiny.en, Ollama with `qwen2.5:3b`, and the local voice endpoint were present on this machine. A real speaker at the microphone was unavailable for measurement. The 1.5-second target and recognition accuracy remain unverified. Mocked tests cover rejection and retry, cancellation, clipping, audio preparation and the streamed line arriving ahead of the model’s action.

For the paired run, serve the instrumented baseline and the revised branch in turn with the same browser, microphone, model, resident, location and prompts. Preserve the first turn in each run so warm and cold starts can be assessed. Save the timing log for each revision, then compare per-stage medians and 90th percentiles, wrong or missed transcripts, retries and replies with no audio. Redact personal speech before sharing either log.

| Turns | Say this in order |
| --- | --- |
| 1–5 | “Hello.” · “How’s your day going?” · “What’s your name?” · “It’s quiet here today.” · “Are you in a hurry?” |
| 6–10 | “What do you do for work?” · “Have you got any children?” · “Are you seeing anyone?” · “What are you doing right now?” · “Is it raining?” |
| 11–15 | “Fancy a walk with me?” · “Shall we head down this street?” · “Can you wait here for a minute?” · “Are you coming with me?” · “I’ll see you later.” |
| 16–20 | “What did you say your name was?” · “Do you know whether the café is open?” · “How did you hear about that?” · “Will you be here tomorrow?” · “Can you tell me something about yourself?” |

## Local pipeline

- The microphone records mono PCM and resamples to 16 kHz. A short-window RMS gate rejects steady low-level noise, trims quiet margins and lifts quiet speech with bounded gain. The local English-only model starts loading during microphone capture.
- Ollama receives resident facts, the recent exchange and the current player line. It produces a short reply and gets one faster retry for malformed or rejected output. The fact preceding a streamed line supports early validation. Playback begins once a complete usable line arrives. With the dev voice service, sentence audio requests are issued ahead of playback.
- The action request runs while speech plays. Walking away, interrupting with a newer turn or losing gameplay focus cancels the obsolete request and voice. The resident faces the player while the turn is active. An invalid or missing action issues no movement command.
- Kokoro/eSpeak runs through the Vite development server. A production browser can use its installed local English voice when one is available. Ollama and Whisper retain their existing local models.
