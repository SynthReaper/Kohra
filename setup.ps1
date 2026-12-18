# Run from PowerShell 7 with uv, Node and Docker Desktop installed.
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$env:UV_SYSTEM_CERTS = 'true'
$env:NODE_USE_SYSTEM_CA = '1'
function Assert-KohraExit {
    if ($LASTEXITCODE -ne 0) { throw "Setup failed with exit code $LASTEXITCODE" }
}
if (!(Test-Path .venv/Scripts/python.exe)) {
    uv venv .venv --python 3.12
    Assert-KohraExit
}
if (!(Test-Path .sam/Scripts/python.exe)) {
    uv venv .sam --python 3.12
    Assert-KohraExit
}
uv pip install --python .sam/Scripts/python.exe aws-sam-cli==1.175.0
Assert-KohraExit
uv pip install --python .venv/Scripts/python.exe torch==2.8.0+cpu --index-url https://download.pytorch.org/whl/cpu
Assert-KohraExit
uv pip install --python .venv/Scripts/python.exe -r backend/requirements.lock
Assert-KohraExit
$ProgressPreference = 'SilentlyContinue'
$revision = '07db1be6dbd384c67e36400b3fd0acb0988bd50c'
$files = @{
    'config.json' = 'E3D25DFDD8685F215F5A2B97B64867FD4486329B0A42F95142F22528912E8E0A'
    'preprocessor_config.json' = '9B36B57EBAF20F09BF4C22100CCC21877EA6BFE5AEAD0C00C59F8AF8CCEFACFC'
    'model.safetensors' = 'E1DD179CE7F0B23DAACBF158D03C9E453ADCE0530CFEEE6FF45ECC77E6945924'
}
New-Item -ItemType Directory -Path .local/model -Force | Out-Null
foreach ($file in $files.Keys) {
    $target = ".local/model/$file"
    if (!(Test-Path $target) -or (Get-FileHash $target).Hash -ne $files[$file]) {
        Invoke-WebRequest "https://huggingface.co/prithivMLmods/Weather-Image-Classification/resolve/$revision/$file" -OutFile "$target.part"
        if ((Get-FileHash "$target.part").Hash -ne $files[$file]) { throw "Unexpected content in $file" }
        Move-Item -LiteralPath "$target.part" -Destination $target -Force
    }
}
$sceneRev = '6b7c523703ae26e39be4b03774966f8571c7f523'
$sceneFiles = @{
    'onnx/vision_model_quantized.onnx' = '583FD1110A514667812FEE7D684952AAF82A99B959760C8D7DCA7E0AB9839299'
    'onnx/text_model_quantized.onnx' = '73BAAB855D406190DA9FAA498CFEDF65F15CF309F4CC7385B7B032E6D08E5C3A'
    'tokenizer.json' = 'F7F3B7AF117D467B58374797691A6438D3E6B9E9CEF800DFD5DCED7F697A90CD'
}
New-Item -ItemType Directory -Path .local/scene -Force | Out-Null
foreach ($file in $sceneFiles.Keys) {
    $target = Join-Path .local/scene (Split-Path $file -Leaf)
    if (!(Test-Path $target) -or (Get-FileHash $target).Hash -ne $sceneFiles[$file]) {
        Invoke-WebRequest "https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/$sceneRev/$file" -OutFile "$target.part"
        if ((Get-FileHash "$target.part").Hash -ne $sceneFiles[$file]) { throw "Unexpected content in $file" }
        Move-Item -LiteralPath "$target.part" -Destination $target -Force
    }
}
npm.cmd --prefix frontend ci
Assert-KohraExit
npm.cmd --prefix frontend run build
Assert-KohraExit
docker pull public.ecr.aws/lambda/python:3.12
Assert-KohraExit
Write-Host "Setup complete. Run ./run.ps1 while online once to prepare SAM."
