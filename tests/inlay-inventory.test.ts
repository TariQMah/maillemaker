import { expect, test } from "vitest";
import { changeRingSize, inventoryFor } from "../src/core/inventory.ts";
import { parseProjectFile, toProjectFile } from "../src/core/project-file.ts";
import { newPattern } from "../src/core/pattern.ts";

test("kit quantities apply only to matching bare silver and an explicit zero wins",()=>{
  const size='16 SWG 1/4"';
  const silver={name:"silver",hex:"#c9ccd1"};
  expect(inventoryFor(size,silver)).toEqual({count:3600,estimated:true});
  expect(inventoryFor(size,{...silver,stock:0})).toEqual({count:0,estimated:false});
  expect(inventoryFor('20 AWG 7/64"',silver)).toBeUndefined();
  expect(inventoryFor(size,{...silver,name:"Frost"})).toBeUndefined();
});

test("changing ring size and reopening retrieves only the balance for that size",()=>{
  const first='16 SWG 1/4"', second='18 SWG 3/16"';
  const p=newPattern({cols:4,rows:4,ringSize:first,palette:[{name:"black",hex:"#000000",stock:13}]});
  const other=changeRingSize(p,second);
  expect(other.palette[0].stock).toBeUndefined();
  other.palette[0].stock=0;
  const loaded=parseProjectFile(JSON.stringify(toProjectFile(other))).pattern;
  const back=changeRingSize(loaded,first);
  expect(back.palette[0].stock).toBe(13);
  expect(changeRingSize(back,second).palette[0].stock).toBe(0);
});
