import assert from "node:assert/strict";
import test from "node:test";
import {defaultIllustrationCrop,illustrationGeometry,validIllustrationCrop,BAKUGAN_HEX_RATIO} from "../lib/content/card-illustration";
import {cardArtworkRotation} from "../lib/content/card-art";
test("agreed crop presets and exactly one canonical orientation",()=>{
  for(const type of ["Action","Hero"])assert.deepEqual(defaultIllustrationCrop(type),{width:.81,centerX:.5,centerY:.385});
  for(const type of ["Evo","Character"])assert.deepEqual(defaultIllustrationCrop(type),{width:.75,centerX:.5,centerY:.37});
  assert.equal(defaultIllustrationCrop("Baku-Gear").width,.7);
  for(const type of ["Flip","Flip Hero"]){assert.equal(cardArtworkRotation(type),-90);assert.deepEqual(defaultIllustrationCrop(type),{width:.35,centerX:.5,centerY:.405});}
  const g=illustrationGeometry(160,224,"Flip",defaultIllustrationCrop("Flip"));
  assert.equal(g.orientedWidth,224);assert.equal(g.orientedHeight,160);assert.ok(Math.abs(g.width/g.height-BAKUGAN_HEX_RATIO)<1e-10);
  assert.equal(validIllustrationCrop({width:NaN,centerX:.5,centerY:.5}),false);
});
