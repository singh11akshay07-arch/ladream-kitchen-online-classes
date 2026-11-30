const form = document.getElementById("loginForm");
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const message = document.getElementById("message");
  message.textContent = "Signing in…";
  const data = Object.fromEntries(new FormData(form));
  try {
    const response = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to sign in.");
    location.href = result.user.role === "admin" ? "/admin.html" : "/student.html";
  } catch (err) { message.textContent = err.message; }
});
