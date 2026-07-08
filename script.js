const launchTime = new Date("2026-07-05T00:00:00+08:00").getTime();

function padNumber(value) {
  return String(value).padStart(2, "0");
}

function updateRuntime() {
  const runtimeNode = document.querySelector("#runtime");
  if (!runtimeNode) return;

  const now = Date.now();
  const diff = Math.max(0, now - launchTime);
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  runtimeNode.textContent = `${days} 天 ${padNumber(hours)}:${padNumber(minutes)}:${padNumber(seconds)}`;
}

updateRuntime();
window.setInterval(updateRuntime, 1000);
