// Use the dialog's own close action so form resets and nested dialogs still work.
document.addEventListener("click", (event) => {
	const backdrop = event.target;
	if (!backdrop.matches(".modal")) return;

	const close = backdrop.querySelector(
		'.close-btn, .close, button[onclick="closePasswordModal()"]',
	);
	close?.click();
});
