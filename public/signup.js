const form = document.getElementById("signupForm");
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = document.getElementById("message");
  const data = Object.fromEntries(new FormData(form));
  if (data.password !== data.confirmPassword) { message.textContent = "Your passwords do not match."; return; }
  delete data.confirmPassword;
  message.textContent = "Submitting your registration…";
  try {
    const response = await fetch("/api/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to register.");
    form.reset();
    message.textContent = result.message || "Registration submitted. Please wait for admin approval.";
  } catch (error) { message.textContent = error.message; }
});
