import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {load} from 'cheerio';
import {ContentStore} from '../src/content-store.mjs';
import {targetPath} from '../src/common.mjs';
import {createMarkdown,renderMarkdown} from '../src/markdown.mjs';
import {indexImageEntry} from '../src/index-images.mjs';
import {resolveDiagramLink} from '../src/diagram-links.mjs';
import {campaignReference} from '../src/campaign-view.mjs';

// Captured with Obsidian 1.15.1's metadata parser and first-destination lookup.
// The vault contract test checks this fixture against the Python reader's copy.
const {source,files,aliases,cases}=JSON.parse(fs.readFileSync(new URL('./fixtures/obsidian-links.json',import.meta.url)));
const entries=files.map(id=>{
  const target=targetPath(id),extension=path.posix.extname(id);
  return extension==='.md' ? {id,target,extension,slug:target.slice(0,-3),
    name:path.posix.basename(id,'.md'),note:{metadata:{aliases:aliases[id]}}} : {id,target,extension};
});
const store=new ContentStore(entries);
const context={date:'1750-01-01',campaigns:[]};
const env={entry:entries.find(e=>e.id===source),date:context.date,context,store};
const md=createMarkdown();

for (const [label,inventory] of [['local',store],['compiled',new ContentStore(entries,[],{},store.compileLookups())]]) {
  test('authored destinations follow Obsidian in the '+label+' store',()=>{
    for (const [style,raw,expected] of cases) {
      if (style==='image') {
        assert.equal(indexImageEntry(inventory,raw,source)?.id??null,expected,raw);
        continue;
      }
      const syntax=style==='markdown' ? (raw.endsWith('.png')?'!':'')+'[link]('+raw+')'
        : (style==='embed'?'!':'')+'[['+raw+']]';
      const warnings=[];
      const $=load(renderMarkdown(md,syntax,{...env,store:inventory,warnings}).html,{},false);
      const url=$('img').attr('src') || $('a').attr('href') || '';
      const route=decodeURIComponent(url.split(/[?#]/)[0]);
      const target=route.startsWith('/page/') ? inventory.bySlug.get(route.slice(6))
        : route.startsWith('/assets/') ? inventory.assets.get(route.slice(8)) : undefined;
      assert.equal(target?.id??null,expected,syntax);
      if (style==='markdown' && !expected) {
        assert.equal($('a,img').length,0,syntax);
        assert.equal($.text().trim(),'link',syntax);
      }
      if (style!=='markdown' && !expected) assert.match(warnings[0],/Missing wikilink target/,syntax);
      if (raw.includes('#Beach')) {
        assert.match(url,/#beach$/);
        assert.equal($('a').text(),'Coast');
      }
    }
  });
}

test('metadata aliases and website routes stay separate from authored paths',()=>{
  assert.equal(store.lookup('Coast').entry.id,'West/Shore.md');
  assert.equal(resolveDiagramLink('Coast',env).page,'west/shore');
  assert.equal(resolveDiagramLink('../West/Shore.md#Beach',env).page,'west/shore');
  assert.equal(resolveDiagramLink('Old/Shore.md',env),null);
  assert.equal(resolveDiagramLink('Old/Coast',env),null);
  const $=load(renderMarkdown(md,'[site](/taelgarverse/west/shore.md) [[Coast]] [[#Beach]]',{...env,warnings:[]}).html,{},false);
  assert.match($('a').first().attr('href'),/^\/page\/west\/shore/);
  assert.equal($('a').length,2);
  assert.equal($('a').last().attr('href'),'#beach');
});

test('campaign links decode local Markdown URLs once and preserve literal targets',()=>{
  assert.equal(campaignReference('[[Map%20One|Map]]').target,'Map%20One');
  assert.equal(campaignReference('[Map](Map%20One.md)').target,'Map One.md');
  assert.equal(campaignReference('[Map](Map%2520One.md)').target,'Map%20One.md');
  assert.equal(campaignReference('[Map](https://example.org/Map%20One)').target,'https://example.org/Map%20One');
});
