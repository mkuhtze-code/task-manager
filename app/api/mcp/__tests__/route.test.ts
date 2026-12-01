import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const {auth,readDay,stage,commit}=vi.hoisted(()=>({auth:vi.fn(),readDay:vi.fn(),stage:vi.fn(),commit:vi.fn()}));
vi.mock('@/lib/claudeAuth',()=>({authenticateClaudeRequest:(...args:unknown[])=>auth(...args)}));
vi.mock('@/app/api/claude/v1/day/route',()=>({GET:(...args:unknown[])=>readDay(...args)}));
vi.mock('@/app/api/claude/v1/proposals/route',()=>({POST:(...args:unknown[])=>stage(...args)}));
vi.mock('@/app/api/claude/v1/proposals/[proposalId]/commit/route',()=>({POST:(...args:unknown[])=>commit(...args)}));

import { POST } from '@/app/api/mcp/route';

const bearer='Bearer dkt_live_'+'a'.repeat(44);
function request(body:unknown) {
 return new NextRequest('https://dokkit.space/app/api/mcp',{method:'POST',headers:{authorization:bearer,'content-type':'application/json'},body:JSON.stringify(body)});
}
describe('remote MCP transport',()=>{
 beforeEach(()=>{
  vi.clearAllMocks();
  auth.mockResolvedValue({ok:true,userId:'user-1',tokenId:'token-1',scopes:['day:read','proposals:write','proposals:commit']});
  readDay.mockResolvedValue(new Response(JSON.stringify({day:'ok'}),{headers:{'content-type':'application/json'}}));
  stage.mockResolvedValue(new Response(JSON.stringify({proposalId:'p-1',reviewUrl:'/app/review/p-1',proposals:[],message:'Nothing has been written.'}),{status:201,headers:{'content-type':'application/json'}}));
  commit.mockResolvedValue(new Response(JSON.stringify({error:'Owner approval required'}),{status:409,headers:{'content-type':'application/json'}}));
 });
 it('lists exactly the three supported tools',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:1,method:'tools/list'}));
  const body=await response.json();
  expect(body.result.tools.map((tool:{name:string})=>tool.name)).toEqual([
   'dokkit_read_day','dokkit_stage_proposals','dokkit_commit_approved_proposals',
  ]);
 });
 it('stages through the existing proposals route',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'dokkit_stage_proposals',arguments:{rawText:'Call Ben tomorrow at 9'}}}));
  const body=await response.json();
  expect(stage).toHaveBeenCalledOnce();
  expect(body.result.structuredContent.proposalId).toBe('p-1');
  expect(body.result.structuredContent.message).toContain('Nothing has been written');
 });
 it('returns unapproved commits as MCP tool errors',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'dokkit_commit_approved_proposals',arguments:{proposalId:'p-1',confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
 });
 it('rejects user identifiers and unrecognised arguments',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:4,method:'tools/call',params:{name:'dokkit_read_day',arguments:{date:'2026-12-01',timeZone:'Pacific/Auckland',userId:'other'}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(readDay).not.toHaveBeenCalled();
 });
});
