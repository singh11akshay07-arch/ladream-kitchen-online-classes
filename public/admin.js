const classNames={vegetarian:"🥬 Vegetarian",nonveg:"🍗 Non-Vegetarian",combined:"🍽️ Combined Cooking",festive:"🎄 Festive Cooking",diwali:"🪔 Diwali Cooking"};
const $=id=>document.getElementById(id);
async function api(url,options={}){const r=await fetch(url,options);const d=await r.json();if(!r.ok)throw new Error(d.error||"Request failed");return d;}
function esc(s=""){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
async function init(){const me=await api("/api/me");if(!me.user||me.user.role!=="admin"){location.href="/login.html";return;}await refreshAll();}
async function refreshAll(){
 const data=await api("/api/students");
 $("students").innerHTML=data.students.map(s=>`<tr><td>${esc(s.fullName)}</td><td>${esc(s.username)}</td><td>${classNames[s.classCategory]||s.classCategory}</td><td>${esc(s.startsAt||"—")}</td><td>${esc(s.expiresAt||"—")}</td><td>${s.active?"Active":"Inactive"}</td><td><button class="mini-btn" data-edit="${s.id}">Edit</button> <button class="mini-btn" data-active="${s.id}" data-value="${s.active}">${s.active?"Deactivate":"Activate"}</button> <button class="mini-btn danger" data-delete="${s.id}">Delete</button></td></tr>`).join("")||'<tr><td colspan="7">No student accounts yet.</td></tr>';
 document.querySelectorAll("[data-edit]").forEach(b=>b.addEventListener("click",()=>editStudent(data.students.find(s=>s.id===b.dataset.edit))));
 document.querySelectorAll("[data-active]").forEach(b=>b.addEventListener("click",async()=>{try{await api("/api/students/"+b.dataset.active,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({active:b.dataset.value!=="true"})});await refreshAll();}catch(e){$("listMessage").textContent=e.message;}}));
 document.querySelectorAll("[data-delete]").forEach(b=>b.addEventListener("click",async()=>{const s=data.students.find(x=>x.id===b.dataset.delete);if(!confirm(`Permanently delete ${s.fullName}'s account? This cannot be undone.`))return;try{await api("/api/students/"+s.id,{method:"DELETE"});$("listMessage").textContent="Student account deleted.";await refreshAll();}catch(e){$("listMessage").textContent=e.message;}}));
 const lessons=await api("/api/lessons");
 $("lessonsList").innerHTML=lessons.lessons.map(l=>`<div class="admin-lesson"><span><strong>${esc(l.title)}</strong><small>${classNames[l.class_category]||classNames[l.category]||""}</small></span><button class="mini-btn danger" data-lesson="${l.id}">Delete</button></div>`).join("")||"<p>No lessons yet.</p>";
 document.querySelectorAll("[data-lesson]").forEach(b=>b.addEventListener("click",async()=>{if(!confirm("Delete this lesson?"))return;try{await api("/api/lessons/"+b.dataset.lesson,{method:"DELETE"});await refreshAll();}catch(e){$("listMessage").textContent=e.message;}}));
}
async function editStudent(s){
 const fullName=prompt("Student full name:",s.fullName);if(fullName===null)return;
 const username=prompt("Username:",s.username);if(username===null)return;
 const classCategory=prompt("Class category: vegetarian, nonveg, combined, festive or diwali",s.classCategory);if(classCategory===null)return;
 if(!classNames[classCategory]){alert("Please enter one of: vegetarian, nonveg, combined, festive, diwali.");return;}
 const startsAt=prompt("Start date (YYYY-MM-DD):",s.startsAt||"");if(startsAt===null)return;
 const expiresAt=prompt("Expiry date (YYYY-MM-DD):",s.expiresAt||"");if(expiresAt===null)return;
 const password=prompt("New password (leave blank to keep current password):","");
 try{await api("/api/students/"+s.id,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({fullName,username,classCategory,startsAt,expiresAt,password:password||undefined})});$("listMessage").textContent="Student profile updated.";await refreshAll();}catch(e){$("listMessage").textContent=e.message;}
}
$("studentForm").addEventListener("submit",async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));if(!data.startsAt)data.startsAt=new Date().toISOString().slice(0,10);try{await api("/api/students",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)});$("studentMessage").textContent="Student account created. Share the login details privately.";e.currentTarget.reset();await refreshAll();}catch(err){$("studentMessage").textContent=err.message;}});
$("lessonForm").addEventListener("submit",async e=>{e.preventDefault();try{const r=await fetch("/api/lessons",{method:"POST",body:new FormData(e.currentTarget)});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not publish lesson.");$("lessonMessage").textContent="Lesson published successfully.";e.currentTarget.reset();await refreshAll();}catch(err){$("lessonMessage").textContent=err.message;}});
$("refresh").addEventListener("click",refreshAll);
$("logout").addEventListener("click",async()=>{await fetch("/api/logout",{method:"POST"});location.href="/";});
init().catch(e=>{document.body.innerHTML="<p class='message'>"+esc(e.message)+"</p>";});
