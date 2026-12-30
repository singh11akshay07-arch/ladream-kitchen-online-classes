const form = document.getElementById("signupForm");
const money = n => "R" + Number(n || 0).toLocaleString("en-ZA") + " / month";
(async()=>{try{const r=await fetch("/api/public-settings");if(!r.ok)return;const s=await r.json();const names={vegetarian:"Vegetarian",nonveg:"Non-Vegetarian",combined:"Combined Cooking",festive:"Festive Cooking",diwali:"Diwali Cooking"};document.getElementById("signupPrices").textContent=Object.entries(names).map(([k,v])=>v+": "+money(s.prices?.[k]??(k==="vegetarian"?150:100))).join(" · ");const b={bankName:"FNB/RMB",accountName:"Veronica Solomon",accountNumber:"63077468271",accountType:"Savings Account",branchCode:"250655",...(s.bankDetails||{})};const fields=[["Bank",b.bankName],["Account name",b.accountName],["Account number",b.accountNumber],["Account type",b.accountType],["Branch code",b.branchCode],["Payment reference",b.paymentReference],["Payment instructions",b.paymentInstructions]];const html=fields.filter(x=>x[1]).map(x=>`<p><strong>${x[0]}:</strong> ${String(x[1]).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}</p>`).join("");document.getElementById("bankDetails").innerHTML=html||"<p>Banking details will be displayed here once provided by La’Dream Kitchen.</p>";const phone=s.contactNumber||"+27 62 987 4139";const a=document.getElementById("signupPhone");a.textContent=phone;a.href="https://wa.me/"+phone.replace(/\D/g,"");}catch(e){}})();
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
