import type * as Leaflet from 'leaflet';
import type {SketchDrawing,SketchCommand,SketchReceipt} from './sketch.js';
export type MapPoint={x:number;y:number};
export type MapFocus={outline:[number,number][];featherPx:number;outsideFade:number};
export type MapNumberedMarker={number:number;at:MapPoint;text?:string};
export type MapPresentation={focus?:MapFocus;numberedMarkers?:MapNumberedMarker[];showKey?:boolean};
export type MapPlace={id:string;name:string;href?:string;point?:[number,number];symbol?:'square'|'open-square'|'diagonal-square'|'crossed-square'|'dot'|'triangle'|'gate';labelPoint?:[number,number];labelAngle?:number;labelAtPin?:boolean;importance:'world'|'continent'|'regional'|'realm'|'local'|'detail'};
export type MapToolsOptions={mount?:HTMLElement;scope?:'local'|'shared';editable?:boolean;drawings?:SketchDrawing[];fullscreenTarget?:HTMLElement;pingEnabled?:boolean;onPing?:(point:MapPoint)=>void|Promise<void>;onCommand?:(command:SketchCommand)=>void|SketchReceipt|Promise<void|SketchReceipt>;onError?:(message:string)=>void};
export type MapViewerHandle=(()=>void)&{
  replaceImage(url:string):Promise<boolean>;
  stopTools():void;
  updateTools(value:Pick<MapToolsOptions,'drawings'|'editable'|'pingEnabled'>):void;
  showPing(point:MapPoint):void;
  update(config:Record<string,unknown>):void;
  updatePlaces(places:MapPlace[]):void;
  updatePresentation(value:MapPresentation):void;
  setPreviewLabel(id:string|null):void;
};
export type MapViewerOptions={
  tools?:MapToolsOptions;
  latitude?:boolean;
  openPlace?:(id:string)=>void;
  imageTiles?:(context:{L:typeof Leaflet;canvas:HTMLElement;config:Record<string,unknown>;bounds:Leaflet.LatLngBounds;getCrop:()=>MapCrop})=>Leaflet.GridLayer|null|undefined;
  decorate?:(context:{L:typeof Leaflet;map:Leaflet.Map;canvas:HTMLElement;config:Record<string,unknown>})=>(()=>void)|void;
};
export type MapCrop={x:number;y:number;width:number;height:number};
export function mountMap(figure:HTMLElement,options?:MapViewerOptions):MapViewerHandle;
