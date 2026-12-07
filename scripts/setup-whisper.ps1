# Downloads the speech-recognition model the game uses for "hold R to speak" (Whisper, Apache-2.0)
# into frontend/public/models/speech, which is git-ignored. base.en (about 79 MB) hears people far
# better than tiny.en (about 41 MB); the game uses base.en when it is installed.
param([ValidateSet('base.en', 'tiny.en')] [string]$Model = 'base.en')
$ErrorActionPreference = 'Stop'
$models = @{
    'base.en' = @{
        revision = '95bf40a508535962c6483ead40270b2e32267508'
        hashes = @{
            'onnx/encoder_model_quantized.onnx' = 'd0d4e59e2842617b39787cece73d7e8f76f99b1697d3386c0e682eca2269f4a1'
            'onnx/decoder_model_merged_quantized.onnx' = 'a25afc5858a20aabb7652cb2d555996ebe10691a69bbdb423d5073d52f060325'
        }
    }
    'tiny.en' = @{
        revision = '79fb389fc764e7c395bd330e9531d9d32ada7049'
        hashes = @{
            'onnx/encoder_model_quantized.onnx' = '8cc3c6f8563d1b3fbd2c5af9f64c2bed8b020bc593c402d1ef53b9f08fbf1b90'
            'onnx/decoder_model_merged_quantized.onnx' = 'dbb2e063b7fbc41d9803b9698f93ecb035c50cbb3fb87b56cb131e4a5eb99059'
        }
    }
}
$chosen = $models[$Model]
$source = "https://huggingface.co/Xenova/whisper-$Model/resolve/$($chosen.revision)"
$destination = Join-Path $PSScriptRoot "../frontend/public/models/speech/whisper-$Model"
$runtime = Join-Path $PSScriptRoot '../frontend/node_modules/onnxruntime-web/dist'
if (!(Test-Path -LiteralPath $runtime)) {
    throw 'Install frontend dependencies before running setup-whisper.ps1'
}
$files = @(
    'config.json', 'generation_config.json', 'preprocessor_config.json',
    'tokenizer.json', 'tokenizer_config.json',
    'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'
)

foreach ($file in $files) {
    $target = Join-Path $destination $file
    $hash = $chosen.hashes[$file]
    if ((Test-Path -LiteralPath $target) -and (!$hash -or (Get-FileHash -LiteralPath $target).Hash -eq $hash)) {
        continue
    }
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target) | Out-Null
    $temp = "$target.part"
    Invoke-WebRequest -Uri "$source/$file" -OutFile $temp -UseBasicParsing
    if ($hash -and (Get-FileHash -LiteralPath $temp).Hash -ne $hash) {
        throw "Checksum failed for $file"
    }
    Move-Item -LiteralPath $temp -Destination $target -Force
}
New-Item -ItemType Directory -Force -Path (Join-Path $destination '../runtime') | Out-Null
foreach ($file in @('ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm')) {
    Copy-Item -LiteralPath (Join-Path $runtime $file) -Destination (Join-Path $destination "../runtime/$file") -Force
}
Write-Output "Whisper $Model files are ready in $destination"
