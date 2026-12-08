$ErrorActionPreference = 'Stop'
# Natural resident voices (Kokoro-82M, Apache-2.0), run on this computer by the dev server.
# Kokoro's phonemizer bundles eSpeak NG (GPL-3.0), so the model goes into the git-ignored
# frontend/public/models/speech/ folder and the voice only runs in the local dev server
# (frontend/voiceServer.js); it is never part of the repository or the public site.
# Restart `npm run dev` afterwards so the dev server picks the voice up.

$revision = '1939ad2a8e416c0acfeecc08a694d14ef25f2231'
$source = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/$revision"
$frontend = Join-Path $PSScriptRoot '../frontend'
$speech = Join-Path $frontend 'public/models/speech'
$model = Join-Path $speech 'kokoro/model'
$voices = Join-Path $speech 'kokoro/voices'
$packageVoices = Join-Path $frontend 'node_modules/kokoro-js/voices'

if (!(Test-Path -LiteralPath $packageVoices)) { throw 'Install frontend dependencies before running setup-voice.ps1' }

$files = @('config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx')
$hashes = @{ 'onnx/model_quantized.onnx' = 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478' }
foreach ($file in $files) {
    $target = Join-Path $model $file
    $hash = $hashes[$file]
    if ((Test-Path -LiteralPath $target) -and (!$hash -or (Get-FileHash -LiteralPath $target).Hash -eq $hash)) { continue }
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target) | Out-Null
    $temp = "$target.part"
    Invoke-WebRequest -Uri "$source/$file" -OutFile $temp -UseBasicParsing
    if ($hash -and (Get-FileHash -LiteralPath $temp).Hash -ne $hash) { throw "Checksum failed for $file" }
    Move-Item -LiteralPath $temp -Destination $target -Force
}

# British voices only; the style files come with the kokoro-js package.
New-Item -ItemType Directory -Force -Path $voices | Out-Null
Get-ChildItem -LiteralPath $packageVoices -Filter 'b?_*.bin' | Copy-Item -Destination $voices -Force

Write-Output "Natural voices are ready in $speech"
