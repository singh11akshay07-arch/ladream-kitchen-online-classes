const classNames={vegetarian:"🥬 Vegetarian",nonveg:"🍗 Non-Vegetarian",combined:"🍽️ Combined Cooking",festive:"🎄 Festive Cooking",diwali:"🪔 Diwali Cooking"};
const $=id=>document.getElementById(id);
async function api(url,options={}){const r=await fetch(url,options);const d=await r.json();if(!r.ok)throw new Error(d.error||"Request failed");return d;}
function esc(s=""){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
async function init(){const me=await api("/api/me");if(!me.user||me.user.role!=="admin"){location.href="/login.html";return;}await refreshAll();}
async function refreshAll(){
 const data=await api("/api/students");
 $("students").innerHTML=data.students.map(s=>`<tr><td>${esc(s.fullName)}</td><td>${esc(s.username)}</td><td>${esc(classNames[s.classCategory]||s.classCategory||s.classType)}</td><td>${esc(s.startsAt||"—")}</td><td>${esc(s.expiresAt||"—")}</td><td>${s.approvalStatus==="pending"?"Pending approval":(s.active?"Active":"Inactive")}</td><td>${s.approvalStatus==="pending"?`<button class="mini-btn" data-approve="${s.id}">Approve</button> `:""}<button class="mini-btn" data-months="${s.id}">Manage months</button> ${s.approvalStatus==="pending"?"":`<button class="mini-btn" data-active="${s.id}" data-value="${s.active}">${s.active?"Deactivate":"Activate"}</button>`}</td></tr>`).join("")||'<tr><td colspan="7">No student accounts yet.</td></tr>';
 document.querySelectorAll("[data-months]").forEach(b=>b.addEventListener("click",()=>manageMonths(data.students.find(s=>s.id===b.dataset.months))));
 document.querySelectorAll("[data-approve]").forEach(b=>b.addEventListener("click",async()=>{try{await api("/api/students/"+b.dataset.approve,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({approvalStatus:"approved",active:true})});$("listMessage").textContent="Student approved. Grant their lesson months using Manage months.";await refreshAll();}catch(e){$("listMessage").textContent=e.message;}}));
 document.querySelectorAll("[data-active]").forEach(b=>b.addEventListener("click",async()=>{try{await api("/api/students/"+b.dataset.active,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({active:b.dataset.value!=="true"})});await refreshAll();}catch(e){$("listMessage").textContent=e.message;}}));
 const lessons=await api("/api/lessons");
 $("lessonsList").innerHTML=lessons.lessons.map(l=>`<div class="admin-lesson"><span><strong>${esc(l.title)}</strong><small>${esc(l.month_key||"Legacy lesson")} · ${esc(classNames[l.class_category]||l.class_category||l.category)}</small></span><button class="mini-btn danger" data-lesson="${l.id}">Delete</button></div>`).join("")||"<p>No lessons yet.</p>";
 document.querySelectorAll("[data-lesson]").forEach(b=>b.addEventListener("click",async()=>{if(!confirm("Delete this lesson?"))return;try{await api("/api/lessons/"+b.dataset.lesson,{method:"DELETE"});await refreshAll();}catch(e){$("listMessage").textContent=e.message;}}));
}
async function manageMonths(student){
 try{
  const current=await api(`/api/students/${student.id}/month-access`);
  const entered=prompt(`Monthly lesson access for ${student.fullName}\nEnter months separated by commas, using YYYY-MM format.\nExample: 2026-12, 2027-01\nLeave blank to remove all monthly access.`,(current.months||[]).join(", "));
  if(entered===null)return;
  const months=entered.split(",").map(x=>x.trim()).filter(Boolean);
  await api(`/api/students/${student.id}/month-access`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({months})});
  $("listMessage").textContent=`Monthly access updated for ${student.fullName}.`;
 }catch(e){$("listMessage").textContent=e.message;}
}
$("studentForm").addEventListener("submit",async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));data.classCategory=data.classType;try{await api("/api/students",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)});$("studentMessage").textContent="Student account created. Now use Manage months to grant lesson access.";e.currentTarget.reset();await refreshAll();}catch(err){$("studentMessage").textContent=err.message;}});
$("lessonForm").addEventListener("submit",async e=>{e.preventDefault();try{const r=await fetch("/api/lessons",{method:"POST",body:new FormData(e.currentTarget)});const d=await r.json();if(!r.ok)throw new Error(d.error||"Could not publish lesson.");$("lessonMessage").textContent="Lesson published successfully.";e.currentTarget.reset();await refreshAll();}catch(err){$("lessonMessage").textContent=err.message;}});
$("refresh").addEventListener("click",refreshAll);
$("logout").addEventListener("click",async()=>{await fetch("/api/logout",{method:"POST"});location.href="/";});
init().catch(e=>{document.body.innerHTML="<p class='message'>"+esc(e.message)+"</p>";});
