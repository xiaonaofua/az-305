#Requires -Version 5
# 移除 AZ-305 学习应用的登录自启（仅当前用户）。
$dst = Join-Path ([Environment]::GetFolderPath('Startup')) 'az305-study.vbs'
if (Test-Path -LiteralPath $dst) {
  Remove-Item -LiteralPath $dst -Force
  Write-Host "已移除自启: $dst"
} else {
  Write-Host "未找到自启文件，无需移除。"
}
