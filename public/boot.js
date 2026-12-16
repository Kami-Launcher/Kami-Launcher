// Runs before the app: the window shows the startup colour straight away instead of a white flash.
// (Kept as its own file because the app's security policy does not allow inline scripts.)
try {
  var colour = localStorage.getItem("game-launcher.splash-bg");
  document.documentElement.style.background = colour || "#08090d";
} catch (error) {
  document.documentElement.style.background = "#08090d";
}
