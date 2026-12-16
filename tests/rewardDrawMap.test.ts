import {test} from 'node:test';
import assert from 'node:assert/strict';
import {filterRewardEntries,rewardDrawColors,rewardMapPoints,summarizeRewardEntries,type RewardMapEntry} from '../src/lib/rewardDrawMap.ts';
const at='2026-12-10T15:00:00.000Z';
const located=(id:string,drawId:string,extra:Partial<RewardMapEntry>={}):RewardMapEntry=>({id,drawId,registeredAt:at,participant:{name:'Persona '+id},delivery:{consent:{accepted:true,purpose:'reward_delivery',policyVersion:'2026-12',acceptedAt:at,scopes:['location']},location:{latitude:9.5,longitude:-73.97,accuracyMeters:12,capturedAt:at,source:'device_geolocation',confirmedForDelivery:true}},...extra});
const draws=[{id:'d1',name:'Sorteo uno'},{id:'d2',name:'Sorteo dos'}];
test('a location shared with the button is drawn without a typed address, coloured by draw',()=>{
 const points=rewardMapPoints([located('a','d1'),located('b','d2')],draws);
 assert.equal(points.length,2);assert.equal(points[0].color,rewardDrawColors(draws).d1);assert.notEqual(points[0].color,points[1].color);
 assert.match(points[0].subtitle,/Ubicación compartida/);assert.equal(points[1].status,'Sorteo dos');
});
test('locations without location consent or confirmation are never drawn',()=>{
 const noScope=located('a','d1');noScope.delivery!.consent.scopes=['address'];
 const unconfirmed=located('b','d1');(unconfirmed.delivery!.location as any).confirmedForDelivery=false;
 const wrongPurpose=located('c','d1');(wrongPurpose.delivery!.consent as any).purpose='marketing';
 assert.deepEqual(rewardMapPoints([noScope,unconfirmed,wrongPurpose],draws),[]);
});
test('filters by draw and registration date, drop withdrawn entries and summarise location coverage',()=>{
 const addressOnly:RewardMapEntry={id:'c',drawId:'d2',registeredAt:'2026-12-01T10:00:00.000Z',delivery:{address:{countryCode:'CO',department:'Cesar',municipality:'Astrea',line1:'Calle 1'},consent:{accepted:true,purpose:'reward_delivery',policyVersion:'1',acceptedAt:at,scopes:['address']}}};
 const entries=[located('a','d1'),located('b','d2'),addressOnly,{id:'d',drawId:'d1',registeredAt:at},{id:'e',drawId:'d1',status:'withdrawn'}];
 assert.deepEqual(filterRewardEntries(entries,{drawId:'d1'}).map(item=>item.id),['a','d']);
 assert.deepEqual(filterRewardEntries(entries,{from:'2026-12-05'}).map(item=>item.id),['a','b','d']);
 assert.deepEqual(filterRewardEntries(entries,{to:'2026-12-05'}).map(item=>item.id),['c']);
 assert.deepEqual(summarizeRewardEntries(filterRewardEntries(entries,{})),{total:4,withLocation:2,addressOnly:1,withoutDelivery:1});
});
