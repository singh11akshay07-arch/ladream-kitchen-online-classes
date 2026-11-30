const classNames={veg:"Vegetarian",nonveg:"Non-Vegetarian",both:"Combined"};
const $=id=>document.getElementById(id);
async function api(url,options={}){const r=await fetch(url,options);const d=await r.json();if(!r.ok)throw new Error(d.error||"Request failed");return d;}
async function init(){
 const me=await api("/api/me"); if(!me.user||me.user.role!=="admin"){location.href="/login.html";return;}
 await refreshAll();
}
async function refreshAll(){
 const data=await api("/api/students");
 $("students").innerHTML=data.students.map(s=>`<tr><td>${esc(s.fullName)}</td><td>${esc(s.username)}</td><td>${classNames[s.classType]}</td><td>${esc(s.expiresAt||"—")}</td><td>${s.active?"Active":"Inactive"}</td><td><button class="mini-btn" data-id="${s.id}" data-active="${s.active}">${s.active?"Deactivate":"Activate"}</button> <button class="mini-btn" data-expiry="${s.id}" data-current="${esc(s.expiresAt||"")}">Expiry</button></td></tr>`).join("");
 document.querySelectorAll("[data-id]").forEach(b=>b.addEventListener("click",async()=>{try{await api("/api/students/"+b.dataset.id,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({active:b.dataset.active!=="true"})});await refreshAll();}catch(e){$("listMessage").textContent=e.message;}}));
 document.querySelectorAll("[data-expiry]").forEach(b=>b.addEventListener("click",async()=>{const next=prompt("Enter the new expiry date (YYYY-MM-DD):",b.dataset.current);if(!next)return;if(!/^\d{4}-\d{2}-\d{2}$/.test(next)){alert("Please use YYYY-MM-DD.");return;}try{await api("/api/students/"+b.dataset.expiry,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({expiresAt:next})});await refreshAll();}catch(e){$("listMessage").textContent=e.message;}}));
 const lessons=await api("/api/lessons");
 $("lessonsList").innerHTML=lessons.lessons.map(l=>`<div class="admin-lesson"><span><strong>${esc(l.title)}</strong><small>${classNames[l.category]}</small></span><button class="mini-btn danger" data-lesson="${l.id}">Delete</button></div>`).join("")||"<p>No lessons yet.</p>";
 document.querySelectorAll("[data-lesson]").forEach(b=>b.addEventListener("click",async()=>{if(!confirm("Delete this lesson?"))return;try{await api("/api/lessons/"+b.dataset.lesson,{method:"DELETE"});await refreshAll();}catch(e){$("listMessage").textContent=e.message;}}));
}
function esc(s=""){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
$("studentForm").addEventListener("submit",async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));if(!data.startsAt)data.startsAt=new Date().toISOString().slice(0,10);try{await api("/api/students",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)});$("studentMessage").textContent="Student account created. Share the login details privately.";e.currentTarget.reset();await refreshAll();}catch(err){$("studentMessage").textContent=err.message;}});
$("lessonForm").addEventListener("submit",async e=>{e.preventDefault();try{const r=await fetch("/api/lessons",{method:"POST",body:new FormData(e.currentTarget)});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not publish lesson.");$("lessonMessage").textContent="Lesson published successfully.";e.currentTarget.reset();await refreshAll();}catch(err){$("lessonMessage").textContent=err.message;}});
$("refresh").addEventListener("click",refreshAll);
$("logout").addEventListener("click",async()=>{await fetch("/api/logout",{method:"POST"});location.href="/";});
init().catch(e=>{document.body.innerHTML="<p class='message'>"+esc(e.message)+"</p>";});
