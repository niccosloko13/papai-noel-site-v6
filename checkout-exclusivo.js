(()=>{"use strict";
const $=s=>document.querySelector(s),digits=v=>String(v||"").replace(/\D/g,"");
const token=new URLSearchParams(location.search).get("token")||"",form=$("#exclusiveForm"),button=$("#submitOrder"),message=$("#formMessage");
let lastCep="",controller=null;
function say(value){message.textContent=value}
function formatCpf(value){const d=digits(value).slice(0,11);return d.replace(/^(\d{3})(\d)/,"$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/,"$1.$2.$3").replace(/\.(\d{3})(\d)/,".$1-$2")}
function validCpf(value){const cpf=digits(value);if(cpf.length!==11||/^(\d)\1{10}$/.test(cpf))return false;let sum=0;for(let i=0;i<9;i++)sum+=Number(cpf[i])*(10-i);let check=(sum*10)%11;if(check===10)check=0;if(check!==Number(cpf[9]))return false;sum=0;for(let i=0;i<10;i++)sum+=Number(cpf[i])*(11-i);check=(sum*10)%11;if(check===10)check=0;return check===Number(cpf[10])}
if(!/^[a-f0-9]{64}$/.test(token)){button.disabled=true;say("Este link exclusivo não é válido. Solicite um novo link ao atendimento.")}
$("#cpf").addEventListener("input",e=>{e.target.value=formatCpf(e.target.value)});
function clearAddress(){["address","neighborhood","city","state"].forEach(id=>{const f=$("#"+id);f.value="";f.readOnly=false})}
async function lookupCep(value){
 if(value.length!==8||value===lastCep)return;lastCep=value;if(controller)controller.abort();controller=new AbortController();$("#cepStatus").textContent="Buscando endereço...";
 try{
  const response=await fetch("/api/cep?cep="+encodeURIComponent(value),{signal:controller.signal,cache:"no-store"}),data=await response.json();
  if(!response.ok||!data.ok)throw Error(data.error||"CEP indisponível");
  [["address",data.address],["neighborhood",data.neighborhood],["city",data.city],["state",data.state]].forEach(([id,val])=>{const f=$("#"+id);f.value=val||"";f.readOnly=!!val});
  $("#cepStatus").textContent="Endereço localizado. Confira e informe somente o número da residência.";
  if(!data.address)$("#address").focus();else $("#number").focus();
 }catch(error){if(error.name==="AbortError")return;lastCep="";$("#cepStatus").textContent="Não foi possível localizar o CEP. Confira os números e preencha o endereço manualmente.";clearAddress()}finally{controller=null}
}
$("#cep").addEventListener("input",e=>{const d=digits(e.target.value).slice(0,8);e.target.value=d.length>5?d.slice(0,5)+"-"+d.slice(5):d;if(d.length<8){lastCep="";if(controller)controller.abort();clearAddress();$("#cepStatus").textContent="Digite os 8 números do CEP"}if(d.length===8)lookupCep(d)});
form.addEventListener("submit",async e=>{
 e.preventDefault();say("");
 const data={accessKey:token,customerName:$("#customerName").value.trim(),cpf:digits($("#cpf").value),cep:digits($("#cep").value),address:$("#address").value.trim(),number:$("#number").value.trim(),complement:$("#complement").value.trim(),neighborhood:$("#neighborhood").value.trim(),city:$("#city").value.trim(),state:$("#state").value.trim().toUpperCase(),acceptTerms:$("#acceptTerms").checked};
 if(data.cep.length!==8){say("Informe um CEP válido.");$("#cep").focus();return}
 if(data.customerName.length<3){say("Informe seu nome completo.");$("#customerName").focus();return}
 if(!validCpf(data.cpf)){say("Confira o CPF informado.");$("#cpf").focus();return}
 if(data.address.length<3||!data.number||data.neighborhood.length<2||data.city.length<2||!/^[A-Z]{2}$/.test(data.state)){say("Confira o endereço e informe o número da residência.");$("#number").focus();return}
 if(!data.acceptTerms){say("É necessário aceitar os termos para continuar.");$("#acceptTerms").focus();return}
 button.disabled=true;button.textContent="Registrando pedido...";
 try{
  const response=await fetch("/api/checkout-exclusive",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}),result=await response.json();
  if(!response.ok)throw Error(result.error||"Não foi possível registrar o pedido.");
  localStorage.setItem("natal_customer_order_access",JSON.stringify({id:result.id,accessKey:result.accessKey}));
  location.href="/pagamento-pedido.html?id="+encodeURIComponent(result.id);
 }catch(error){say(error.message||"Falha ao registrar. Tente novamente.");button.disabled=false;button.innerHTML='Continuar para o Pix <span aria-hidden="true">→</span>'}
});
})();