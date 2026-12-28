$ErrorActionPreference = 'Stop'
$models = @(
    @('depth','depth-anything/Depth-Anything-V2-Small-hf','5426e4f0f36572d16453bbda7a8389317b1bef99','3152477ce0d8d6978d76b995120de97cb5b928701fd0f817769f59e249a16b70'),
    @('objects','PekingU/rtdetr_r18vd','ac77a11ff0170a41b771c03264987f8ce2b0d753','fe87a5a30f5daf298d10794c7682a63b6107986f97d6a770ba948d89e4340093')
)
foreach ($model in $models) {
    $name, $repo, $revision, $sha = $model
    $dir = Join-Path $PSScriptRoot "models\$name"
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    foreach ($file in 'config.json','preprocessor_config.json','model.safetensors') {
        $target = Join-Path $dir $file
        if ($file -eq 'model.safetensors' -and (Test-Path $target) -and (Get-FileHash $target).Hash -eq $sha) { continue }
        curl.exe --retry 2 -fsSL "https://huggingface.co/$repo/resolve/$revision/$file" -o "$target.part"
        if ($LASTEXITCODE -ne 0) { throw "Download failed: $name/$file" }
        if ($file -eq 'model.safetensors' -and (Get-FileHash "$target.part").Hash -ne $sha) { throw "Invalid SHA256: $name" }
        Move-Item -Force -LiteralPath "$target.part" -Destination $target
    }
    Write-Host "$name OK"
}
