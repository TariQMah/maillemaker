import { expect, test } from "vitest";
import { newPattern } from "../src/core/pattern.ts";
import { parseProjectFile, toProjectFile } from "../src/core/project-file.ts";

test("older projects that saved ring stock still open, without the stock",()=>{
  const p=newPattern({cols:4,rows:4,ringSize:'16 SWG 1/4"',palette:[{name:"black",hex:"#000000"}]});
  const file=JSON.parse(JSON.stringify(toProjectFile(p)));
  Object.assign(file.pattern.palette[0],{stock:13,stockBySize:{'18 SWG 3/16"':5}});
  expect(parseProjectFile(JSON.stringify(file)).pattern).toEqual(p);
});

test("a file that isn't JSON gets a plain-language error",()=>{
  expect(()=>parseProjectFile("{nope")).toThrow("not a valid maillemaker project");
});
