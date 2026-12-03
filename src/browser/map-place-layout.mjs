import RBush from 'rbush';

function rectangle(x,y,width,height){
  return {minX:x,minY:y,maxX:x+width,maxY:y+height};
}

const inset=2;
const centeredOffsets=[[0,0],[3,0],[-3,0],[0,3],[0,-3],[6,0],[-6,0],[0,6],[0,-6]];
function labelPositions({anchor,width,height,atPin,pinWidth=0,pinHeight=0}){
  const {x,y}=anchor;
  if(!atPin)return centeredOffsets.map(([dx,dy])=>rectangle(x-width/2+dx,y-height/2+dy,width,height));
  const dx=pinWidth/2+5,dy=pinHeight/2+4;
  return [
    rectangle(x+dx,y-height/2,width,height),
    rectangle(x-dx-width,y-height/2,width,height),
    rectangle(x+dx,y-dy-height,width,height),
    rectangle(x+dx,y+dy,width,height),
    rectangle(x-dx-width,y-dy-height,width,height),
    rectangle(x-dx-width,y+dy,width,height),
    rectangle(x-width/2,y-dy-height,width,height),
    rectangle(x-width/2,y+dy,width,height),
  ];
}

// Labels arrive in importance order. An accepted label keeps its position
// while each lower-priority label tries the nearby positions for its anchor.
export function layoutPlaceLabels(labels,pins,bounds){
  const index=new RBush();
  index.load(pins.map(({anchor,width,height})=>rectangle(anchor.x-width/2,anchor.y-height/2,width,height)));
  const placed=[];
  for(const label of labels){
    const position=labelPositions({...label,width:label.width+2*inset,height:label.height+2*inset}).find(box=>
      box.minX>=bounds.minX && box.minY>=bounds.minY && box.maxX<=bounds.maxX && box.maxY<=bounds.maxY && !index.collides(box));
    if(!position)continue;
    index.insert(position);
    placed.push({...label,left:position.minX+inset-label.anchor.x,top:position.minY+inset-label.anchor.y});
  }
  return placed;
}
