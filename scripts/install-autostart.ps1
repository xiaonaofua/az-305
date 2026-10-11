#Requires -Version 5
# 在当前用户的「启动」文件夹安装 AZ-305 学习应用的登录自启：
# 登录 Windows 后隐藏启动本地服务（端口 3210），并自动打开浏览器。
# 免管理员权限；仅影响当前用户。
$ErrorActionPreference = 'Stop'

$repo = Split-Path -Parent $PSScriptRoot
$template = Join-Path $repo 'scripts\start-server.vbs'
if (-not (Test-Path -LiteralPath $template)) {
  throw "找不到模板脚本: $template"
}

$startup = [Environment]::GetFolderPath('Startup')
$dst = Join-Path $startup 'az305-study.vbs'

$vbs = (Get-Content -LiteralPath $template -Raw).Replace('__REPO__', $repo)
Set-Content -LiteralPath $dst -Value $vbs -Encoding ASCII

Write-Host "已安装登录自启:"
Write-Host "  $dst"
Write-Host ""
Write-Host "立即测试:  wscript.exe `"$dst`""
Write-Host "下次登录时自动启动。卸载: npm run autostart:uninstall"
