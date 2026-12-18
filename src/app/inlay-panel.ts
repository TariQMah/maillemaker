import compact from "../../tools/e41-inlay/profiles/compact.json";
import { kitRings } from "../core/inventory.ts";
import { parseProjectFile, type ProjectFile } from "../core/project-file.ts";
import { findRingSize } from "../core/ring-sizes.ts";
import { sheetSizeMm } from "../core/counts.ts";
import { current, layout, onRefresh, setPattern, setStatus, state } from "./state.ts";

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export async function reviewInlay(project: ProjectFile, allowLarger = false) {
  const p = project.pattern;
  findRingSize(p.ringSizes[0]);
  // Carry forward explicit balances only for the same size and finish.
  const mine = current("mine");
  const palette = p.palette.map(color => {
    if (color.stock !== undefined) return color;
    const match = mine.palette.find(c => c.name===color.name && c.hex===color.hex && c.material?.sku===color.material?.sku);
    const balance = mine.ringSizes[0] === p.ringSizes[0] ? match?.stock : match?.stockBySize?.[p.ringSizes[0]];
    return balance === undefined ? color : {...color,stock:balance};
  });
  await setPattern({...p, palette}, "claude", allowLarger);
  setStatus("Draft ready for review");
}

async function imageData(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1,1000/Math.max(bitmap.width,bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    canvas.getContext("2d")!.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return canvas.toDataURL("image/png");
  } finally { bitmap.close(); }
}

export function initInlayPanel() {
  const form = get<HTMLFormElement>("inlay-form"), button=get<HTMLButtonElement>("generate-inlay");
  const file=get<HTMLInputElement>("inlay-image"), review=get<HTMLInputElement>("inlay-project");
  const feedback=get("inlay-feedback");
  const showError=(error:unknown)=>{ feedback.textContent=error instanceof Error?error.message:String(error); };
  get("choose-inlay-project").onclick=()=>review.click();
  review.onchange=async()=>{
    const f=review.files?.[0]; review.value="";
    if(!f) return;
    try { await reviewInlay(parseProjectFile(await f.text())); feedback.textContent=f.name; }
    catch(e){showError(e);}
  };
  get("example-inlay").onclick=async()=>{
    try {
      const resp=await fetch(`${import.meta.env.BASE_URL}examples/compact-lamb.maillemaker.json`);
      if(!resp.ok) throw new Error("The lamb example could not be loaded.");
      await reviewInlay(parseProjectFile(await resp.text())); feedback.textContent="Compact lamb portrait";
    } catch(e){showError(e);}
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    const f=file.files?.[0]; if(!f) return;
    button.disabled=true; feedback.textContent="Comparing candidate sizes…";
    const previousMine=state.docs.mine?.present, previousDraft=state.docs.claude?.present;
    try {
      const p=current(), alternate=get<HTMLSelectElement>("inlay-stock").value==="compact";
      const stock=compact.stocks[0];
      const palette=alternate?Object.entries(compact.palette).map(([name,hex])=>({
        name,hex, material:stock.materials[name as keyof typeof stock.materials]})):p.palette;
      const request={image:await imageData(f),ringSize:alternate?stock.maillemaker_id:p.ringSizes[0],
        relax:alternate?stock.relax:p.relax,palette,widthIn:get<HTMLInputElement>("inlay-width").valueAsNumber,
        heightIn:get<HTMLInputElement>("inlay-height").valueAsNumber};
      const resp=await fetch("/api/inlay",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(request)});
      if(!resp.headers.get("content-type")?.includes("application/json")) throw new Error("Start the local app with npm run dev to generate inlays here.");
      const body=await resp.json();
      if(!resp.ok) throw new Error(body.error || "Generation failed.");
      if(previousMine!==state.docs.mine?.present || previousDraft!==state.docs.claude?.present) throw new Error("The design changed during generation. Generate again to review against the current design.");
      await reviewInlay(parseProjectFile(JSON.stringify(body.project)), request.widthIn>15 || request.heightIn>15);
      feedback.textContent=body.selected.meets_threshold?"Draft generated. Check the smallest features.":"Draft generated. Some detail was lost within these limits.";
    } catch(e){showError(e);} finally {button.disabled=false;}
  };
  const kit=get("kit-stock-list");
  if(kit && !kit.children.length){
    for(const [size,count] of Object.entries(kitRings)) {
      const tr=document.createElement("tr");
      tr.insertCell().textContent=size; tr.insertCell().textContent="≈"+count.toLocaleString(); kit.append(tr);
    }
  }
  onRefresh(()=>{
    const p=current(), ref=get<HTMLImageElement>("inlay-reference");
    ref.hidden=!p.referenceImage;
    if(p.referenceImage && ref.getAttribute("src")!==p.referenceImage) ref.src=p.referenceImage;
    if(!p.referenceImage) ref.removeAttribute("src");
    get<HTMLOptionElement>("inlay-current").textContent=p.ringSizes[0]+" · sheet palette";
    // Generate makes the size in these boxes, so start them at the sheet's size until the user types.
    const l=layout();
    if(l){
      const {widthMm,heightMm}=sheetSizeMm(p,l);
      for(const [id,mm] of [["inlay-width",widthMm],["inlay-height",heightMm]] as const){
        const box=get<HTMLInputElement>(id);
        if(!box.dataset.edited) box.value=String(Math.max(0.1,Math.round(mm/25.4*10)/10));
      }
    }
  });
  for(const id of ["inlay-width","inlay-height"]) get(id).addEventListener("input",e=>{(e.target as HTMLElement).dataset.edited="1";});
}
