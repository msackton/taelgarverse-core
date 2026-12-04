import RBush from 'rbush';
import {defaultMapStyle} from '../map-style.mjs';

function rectangle(x,y,width,height){
  return {minX:x,minY:y,maxX:x+width,maxY:y+height};
}

const centeredOffsets=[[0,0],[3,0],[-3,0],[0,3],[0,-3],[6,0],[-6,0],[0,6],[0,-6]];
const directions={right:[1,0],left:[-1,0],topRight:[1,-1],bottomRight:[1,1],topLeft:[-1,-1],bottomLeft:[-1,1],top:[0,-1],bottom:[0,1]};

// Both the draft and collision layout put the same edge of the text beside the artwork.
export function pinLabelOffset(side,pinWidth,pinHeight,gap,inset=0){
  const [x,y]=directions[side];
  return {dx:x*(pinWidth/2+gap.horizontal+inset),dy:y*(pinHeight/2+gap.vertical+inset),
    anchorX:(1-x)/2,anchorY:(1-y)/2};
}

function labelPositions({anchor,width,height,atPin,pinWidth=0,pinHeight=0},placement){
  const {x,y}=anchor;
  if(!atPin)return centeredOffsets.map(([dx,dy])=>rectangle(x-width/2+dx,y-height/2+dy,width,height));
  return placement.preferredSides.map(side=>{
    const {dx,dy,anchorX,anchorY}=pinLabelOffset(side,pinWidth,pinHeight,placement.pinGapPx);
    return rectangle(x+dx-width*anchorX,y+dy-height*anchorY,width,height);
  });
}

// Labels arrive in importance order. An accepted label keeps its position
// while each lower-priority label tries the nearby positions for its anchor.
export function layoutPlaceLabels(labels,pins,bounds,placement=defaultMapStyle.placement){
  const index=new RBush();
  index.load(pins.map(({anchor,width,height})=>rectangle(anchor.x-width/2,anchor.y-height/2,width,height)));
  const placed=[];
  for(const label of labels){
    const angle=(label.angle??0)*Math.PI/180,cos=Math.abs(Math.cos(angle)),sin=Math.abs(Math.sin(angle));
    const haloInset=(label.haloOutset??defaultMapStyle.labels.halo.outsetPx)+placement.clearancePx;
    const width=label.width+2*haloInset,height=label.height+2*haloInset;
    const position=labelPositions({...label,width:width*cos+height*sin,height:height*cos+width*sin},placement).find(box=>
      box.minX>=bounds.minX && box.minY>=bounds.minY && box.maxX<=bounds.maxX && box.maxY<=bounds.maxY && !index.collides(box));
    if(!position)continue;
    index.insert(position);
    placed.push({...label,...position,left:(position.minX+position.maxX-label.width)/2-label.anchor.x,
      top:(position.minY+position.maxY-label.height)/2-label.anchor.y});
  }
  return placed;
}
