const labels = { vegetarian:"🥬 Vegetarian", nonveg:"🍗 Non-Vegetarian", combined:"🍽️ Combined Cooking", festive:"🎄 Festive Cooking", diwali:"🪔 Diwali Cooking", veg:"🥬 Vegetarian", both:"🍽️ Combined Cooking" };
function esc(s="") { return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }
async function load() {
  const meRes = await fetch("/api/me"); const me = await meRes.json();
  if (!me.user || me.user.role !== "student" || me.expired) { location.href="/login.html"; return; }
  document.getElementById("welcome").textContent = `Welcome, ${me.user.fullName}. Your class: ${labels[me.user.classCategory]}.`;
  document.getElementById("classBadge").textContent = labels[me.user.classCategory];
  const res = await fetch("/api/lessons"); const data = await res.json();
  const grid = document.getElementById("lessonGrid");
  if (!data.lessons?.length) document.getElementById("empty").hidden = false;
  grid.innerHTML = (data.lessons || []).map(l => `<article class="lesson-card">
    ${l.card_key ? `<div class="recipe-image-wrap"><img src="/api/cards/${encodeURIComponent(l.card_key)}" alt="Recipe card for ${esc(l.title)}" oncontextmenu="return false"></div>` : ""}
    <div class="lesson-body"><span class="badge">${labels[l.class_category] || labels[l.category]}</span>${l.month_key ? `<small class="lesson-month">${esc(l.month_key)}</small>` : ""}<h2>${esc(l.title)}</h2><p>${esc(l.description)}</p>
    ${l.recipe_text ? `<details><summary>View recipe notes</summary><div class="recipe-text">${esc(l.recipe_text).replace(/\n/g,"<br>")}</div></details>` : ""}
    ${l.video_url ? `<a class="button full" href="${esc(l.video_url)}" target="_blank" rel="noopener noreferrer">Watch lesson video ↗</a>` : ""}
    </div></article>`).join("");
}
document.getElementById("logout").addEventListener("click", async()=>{await fetch("/api/logout",{method:"POST"});location.href="/";});
load();
