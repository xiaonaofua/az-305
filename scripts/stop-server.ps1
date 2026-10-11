#Requires -Version 5
# 停止监听 3210 端口的 AZ-305 学习应用服务进程（隐藏启动后用它手动停服）。
$conns = Get-NetTCPConnection -LocalPort 3210 -State Listen -ErrorAction SilentlyContinue
if (-not $conns) { Write-Host "3210 未在运行。"; exit 0 }
$conns | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
  try { Stop-Process -Id $_ -Force; Write-Host "已停止 PID $_" }
  catch { Write-Host "停止 PID $_ 失败: $_" }
}
