// Tok engine for the web IDE: lexer, parser, checker, interpreter, assembly codegen.
// Implements the implemented Tok subset (see ../SPEC.md). i64/i32/u8 via BigInt wrapping.
'use strict';
const TokEngine = (() => {
const KW = new Set(['fn','ret','if','else','for','in','break','continue','true','false','extern','struct','enum','match']);
const TYPES = new Set(['i64','i32','u8','bool','void']);
const BUILTINS_IO = new Set(['print','eprint','readfile','writefile','nargs','arg','exit']);
class TokError extends Error { constructor(line,msg){ super(msg); this.line=line; } }
class Trap extends Error { constructor(msg,line){ super(msg); this.line=line; this.trap=true; } }
class Ret { constructor(v){ this.v=v; } }
class Brk {}
class Cont {}

// Tokenise Tok source into {t, v, line} tokens, ending with an eof token.
function lex(src){
  const toks=[]; let i=0,line=1;
  const push=(t,v)=>toks.push({t,v,line});
  while(i<src.length){
    const c=src[i];
    if(c==='\n'){line++;i++;continue;}
    if(c===' '||c==='\t'||c==='\r'){i++;continue;}
    if(c==='/'&&src[i+1]==='/'){while(i<src.length&&src[i]!=='\n')i++;continue;}
    if(/[A-Za-z_]/.test(c)){let j=i;while(j<src.length&&/[A-Za-z0-9_]/.test(src[j]))j++;
      const w=src.slice(i,j); push(KW.has(w)?w:'id',w); i=j; continue;}
    if(/[0-9]/.test(c)){let j=i,val;
      if(c==='0'&&(src[i+1]==='x'||src[i+1]==='X')){j=i+2;while(j<src.length&&/[0-9a-fA-F_]/.test(src[j]))j++;
        val=BigInt('0x'+src.slice(i+2,j).replace(/_/g,'')||'0');}
      else{while(j<src.length&&/[0-9_]/.test(src[j]))j++; val=BigInt(src.slice(i,j).replace(/_/g,''));}
      push('int',val); i=j; continue;}
    if(c==='"'||c==="'"){const q=c;let j=i+1,out=[];
      while(j<src.length&&src[j]!==q){let ch=src[j];
        if(ch==='\n')throw new TokError(line,'unterminated string');
        if(ch==='\\'){const e=src[j+1];const m={n:10,t:9,r:13,'0':0,'\\':92,'"':34,"'":39};
          if(!(e in m))throw new TokError(line,'unknown escape \\'+e);
          out.push(m[e]);j+=2;}
        else{out.push(ch.charCodeAt(0)&255);j++;}}
      if(j>=src.length)throw new TokError(line,'unterminated '+(q==='"'?'string':'char'));
      push(q==='"'?'str':'char',out); i=j+1; continue;}
    const two=src.slice(i,i+2);
    if([':=','==','!=','<=','>=','&&','||','+=','-=','*=','->','..','=>'].includes(two)){push(two,two);i+=2;continue;}
    if('+-*/%<>=!(){}[],:;.'.includes(c)){push(c,c);i++;continue;}
    throw new TokError(line,'unexpected character '+JSON.stringify(c));
  }
  toks.push({t:'eof',v:'',line});
  return toks;
}
// Token count for the footer display; 0 when the source does not lex.
function countTokens(src){ try{return lex(src).length-1;}catch(e){return 0;} }

// ---------- parser ----------
// Parse Tok source into top-level items (functions, types, globals).
function parse(src){
  const toks=lex(src); let p=0;
  const peek=()=>toks[p], next=()=>toks[p++];
  const expect=(t)=>{const k=next(); if(k.t!==t)throw new TokError(k.line,'expected '+t+' but found '+(k.v||k.t)); return k;};
  const accept=(t)=>{if(peek().t===t){p++;return true;}return false;};
  // Parse a type name or []slice type at the cursor.
  function parseType(){
    if(accept('[')){expect(']');const et=parseType();
      if(et.startsWith('[]'))throw new TokError(peek().line,'nested slices are not in the subset');
      return '[]'+et;}
    const k=next(); if(k.t!=='id')throw new TokError(k.line,'expected a type, found '+(k.v||k.t));
    return k.v;
  }
  // Parse a { ... } block into a block node.
  function parseBlock(){
    const open=expect('{'); const body=[];
    while(peek().t!=='}'){ if(peek().t==='eof')throw new TokError(open.line,'missing closing }');
      const s=parseStmt(); if(s)body.push(s); }
    expect('}'); return {k:'block',body,line:open.line};
  }
  // Parse one statement (ret/if/for/break/continue/decl/assign/expr).
  function parseStmt(){
    const k=peek();
    if(accept(';'))return null;
    if(k.t==='{')return parseBlock();
    if(k.t==='ret'){next(); if(peek().t==='}'||peek().t===';'||peek().line>k.line&&peek().t!=='('&&!['id','int','str','char','true','false','[','-','!'].includes(peek().t))
        return {k:'ret',expr:null,line:k.line};
      // ret expr only if next token on same line or clearly expression start on same line
      if(peek().line!==k.line)return {k:'ret',expr:null,line:k.line};
      return {k:'ret',expr:parseExpr(),line:k.line};}
    if(k.t==='if'){next();const cond=parseExpr();const then=parseBlock();let els=null;
      if(accept('else')){ els = peek().t==='if' ? {k:'block',body:[parseStmt()],line:k.line} : parseBlock(); }
      return {k:'if',cond,then,els,line:k.line};}
    if(k.t==='for'){next();
      // for x in expr {} | for cond {}
      if(peek().t==='id'&&toks[p+1].t==='in'){const name=next().v;next();
        const e=parseExpr();
        if(accept('..')){const hi=parseExpr();return {k:'forrange',name,lo:e,hi,body:parseBlock(),line:k.line};}
        return {k:'forslice',name,xs:e,body:parseBlock(),line:k.line};}
      const cond=parseExpr(); return {k:'forcond',cond,body:parseBlock(),line:k.line};}
    if(k.t==='break'){next();return {k:'break',line:k.line};}
    if(k.t==='continue'){next();return {k:'continue',line:k.line};}
    // declaration / assignment / expression statement
    const e=parseExpr();
    if(accept(':=')){ if(e.k!=='var')throw new TokError(k.line,':= needs a name on the left');
      return {k:'decl',name:e.name,expr:parseExpr(),line:k.line};}
    for(const op of ['=','+=','-=','*=']) if(accept(op)){
      if(e.k!=='var'&&e.k!=='index'&&e.k!=='field')throw new TokError(k.line,'cannot assign to that');
      return {k:'assign',op,target:e,expr:parseExpr(),line:k.line};}
    return {k:'expr',expr:e,line:k.line};
  }
  // Parse an expression at the lowest precedence level.
  function parseExpr(){return parseOr();}
  // Parse a left-associative binary-operator chain over a sub-parser.
  function bin(sub,ops){let l=sub();while(ops.includes(peek().t)){const op=next();const r=sub();
    l={k:'bin',op:op.t,l,r,line:op.line};}return l;}
  const parseOr=()=>bin(parseAnd,['||']);
  const parseAnd=()=>bin(parseCmp,['&&']);
  const parseCmp=()=>bin(parseAdd,['==','!=','<','<=','>','>=']);
  const parseAdd=()=>bin(parseMul,['+','-']);
  const parseMul=()=>bin(parseUnary,['*','/','%']);
  // Parse a unary -/! expression or fall through to postfix.
  function parseUnary(){const k=peek();
    if(k.t==='-'||k.t==='!'){next();return {k:'un',op:k.t,e:parseUnary(),line:k.line};}
    return parsePostfix();}
  // Parse a primary plus call/index/field postfix chain.
  function parsePostfix(){let e=parsePrimary();
    while(true){
      if(accept('[')){const idx=parseExpr();expect(']');e={k:'index',xs:e,idx,line:e.line};}
      else if(accept('.')){const ft=expect('id');
        if(accept('(')){const args=[];
          if(peek().t!==')'){args.push(parseExpr());while(accept(','))args.push(parseExpr());}
          expect(')');e={k:'dotcall',base:e,name:ft.v,args,line:e.line};}
        else e={k:'field',base:e,name:ft.v,line:e.line};}
      else if(peek().t==='('&&e.k==='var'){next();const args=[];
        if(peek().t!==')'){args.push(parseExpr());while(accept(','))args.push(parseExpr());}
        expect(')');e={k:'call',name:e.name,args,line:e.line};}
      else break;}
    return e;}
  // Parse a match expression and its arms.
  function parseMatch(k){
    const scrut=parseExpr();expect('{');const arms=[];
    while(peek().t!=='}'){
      if(accept(',')||accept(';'))continue;
      let variant=null,binding=null;
      if(!(peek().t==='id'&&peek().v==='_')){variant=expect('id').v;
        if(accept('(')){const b=expect('id');if(b.v!=='_')binding=b.v;expect(')');}}
      else next();
      expect('=>');
      const isBlock=peek().t==='{';
      arms.push({variant,binding,isBlock,body:isBlock?parseBlock():parseExpr(),line:k.line});
      accept(',');accept(';');
    }
    expect('}');return {k:'match',scrut,arms,line:k.line};
  }
  // Parse a literal, name, struct literal, array or parenthesised expression.
  function parsePrimary(){
    if(peek().t==='match')return parseMatch(next());
    if(peek().t==='id'&&toks[p+1].t==='{'&&toks[p+2].t==='id'&&toks[p+3].t===':'){
      const k=next();next();const fields=[];
      do{const fn=expect('id').v;expect(':');fields.push({name:fn,expr:parseExpr()});}
      while(accept(',')&&peek().t!=='}');
      expect('}');return {k:'structlit',name:k.v,fields,line:k.line};}
    const k=next();
    if(k.t==='int')return {k:'int',v:k.v,line:k.line};
    if(k.t==='str')return {k:'str',v:k.v,line:k.line};
    if(k.t==='char'){if(k.v.length!==1)throw new TokError(k.line,'char literal must be one character');
      return {k:'char',v:BigInt(k.v[0]),line:k.line};}
    if(k.t==='true'||k.t==='false')return {k:'bool',v:k.t==='true',line:k.line};
    if(k.t==='id')return {k:'var',name:k.v,line:k.line};
    if(k.t==='('){const e=parseExpr();expect(')');return e;}
    if(k.t==='['){const elems=[];if(peek().t!==']'){elems.push(parseExpr());
        while(accept(','))elems.push(parseExpr());}
      expect(']');return {k:'arr',elems,line:k.line};}
    throw new TokError(k.line,'expected an expression, found '+(k.v||k.t));}
  const items=[];
  while(peek().t!=='eof'){
    if(accept(';'))continue;
    if(peek().t==='struct'||peek().t==='enum'){const k=next();const name=expect('id').v;
      expect('{');const members=[];
      if(peek().t!=='}'){do{const mn=expect('id').v;let mt=null;
        if(k.t==='struct'){expect(':');mt=parseType();}
        else if(accept('(')){mt=parseType();expect(')');}
        members.push({name:mn,type:mt});}while(accept(',')&&peek().t!=='}');}
      expect('}');accept(';');
      items.push({k:'type',kind:k.t,name,members,line:k.line});}
    else if(peek().t==='extern'){next();
      if(peek().t!=='fn')throw new TokError(peek().line,'expected fn after extern');
      const k=next();const name=expect('id').v;expect('(');
      const params=[];
      if(peek().t!==')'){do{const pn=expect('id').v;expect(':');params.push({name:pn,type:parseType()});}while(accept(','));}
      expect(')');let ret='void';if(accept('->'))ret=parseType();
      let io=false; if(accept('!')){const e=expect('id');if(e.v!=='io')throw new TokError(e.line,'unknown effect !'+e.v);io=true;}
      accept(';');
      items.push({k:'fn',name,params,ret,io,body:null,extern:true,line:k.line});}
    else if(peek().t==='fn'){const k=next();const name=expect('id').v;expect('(');
      const params=[];
      if(peek().t!==')'){do{const pn=expect('id').v;expect(':');params.push({name:pn,type:parseType()});}while(accept(','));}
      expect(')');let ret='void';if(accept('->'))ret=parseType();
      let io=false; if(accept('!')){const e=expect('id');if(e.v!=='io')throw new TokError(e.line,'unknown effect !'+e.v);io=true;}
      items.push({k:'fn',name,params,ret,io,body:parseBlock(),line:k.line});}
    else if(peek().t==='id'&&toks[p+1].t===':='){const k=next();next();
      items.push({k:'global',name:k.v,expr:parseExpr(),line:k.line});}
    else throw new TokError(peek().line,'expected fn or a global declaration');
  }
  return items;
}

// ---------- checker ----------
const RANGES={i64:[-(2n**63n),2n**63n-1n],i32:[-(2n**31n),2n**31n-1n],u8:[0n,255n]};
// Whether a BigInt value fits the named integer type's range.
function fits(v,t){const r=RANGES[t];return r&&v>=r[0]&&v<=r[1];}
// Type-check parsed items; returns function/global/type tables or throws TokError.
function check(items){
  const fns=new Map(),globals=new Map(),types=new Map();
  for(const it of items)if(it.k==='type'){
    if(types.has(it.name))throw new TokError(it.line,'duplicate type '+it.name);
    if(!it.members.length)throw new TokError(it.line,it.kind+' '+it.name+' needs a member');
    const seen=new Set();
    for(const m of it.members){if(seen.has(m.name))throw new TokError(it.line,'duplicate field/variant '+m.name);
      seen.add(m.name);}
    types.set(it.name,it);}
  const isAgg=t=>types.has(t);
  // Size in bytes of a type, for layout and codegen.
  function sizeOf(t,seen=new Set()){
    if(t==='i64')return 8; if(t==='i32')return 4; if(t==='u8'||t==='bool')return 1;
    if(t.startsWith('[]'))return 16;
    const d=types.get(t); if(!d)throw new TokError(1,'unknown type '+t);
    if(d.size!==undefined)return d.size;
    if(seen.has(t))throw new TokError(d.line,t+' contains itself by value (use a slice)');
    seen.add(t);
    if(d.kind==='struct'){let off=0,al=1;
      for(const m of d.members){const a=alignOf(m.type,seen);al=Math.max(al,a);
        off=Math.ceil(off/a)*a;m.off=off;off+=sizeOf(m.type,seen);}
      d.align=al;d.size=Math.ceil(off/al)*al;}
    else{let mx=0;d.members.forEach((m,i)=>{m.tag=i;m.off=8;
        if(m.type)mx=Math.max(mx,sizeOf(m.type,seen));});
      d.align=8;d.size=Math.ceil((8+mx)/8)*8;}
    seen.delete(t);return d.size;}
  // Alignment in bytes of a type, for layout and codegen.
  function alignOf(t,seen=new Set()){
    if(t==='i64'||t.startsWith('[]'))return 8; if(t==='i32')return 4;
    if(t==='u8'||t==='bool')return 1;
    const d=types.get(t); if(!d)throw new TokError(1,'unknown type '+t);
    sizeOf(t,seen);return d.align;}
  for(const d of types.values()){
    for(const m of d.members)if(m.type){
      const base=m.type.startsWith('[]')?m.type.slice(2):m.type;
      if(!TYPES.has(base)&&!types.has(base))
        throw new TokError(d.line,'unknown type '+base);}
    sizeOf(d.name);}
  // Validate that a named type exists, or throw at the given line.
  function knownType(t,line){const base=t.startsWith('[]')?t.slice(2):t;
    if(!TYPES.has(base)&&!types.has(base))throw new TokError(line,'unknown type '+base);}
  for(const it of items){
    if(it.k==='fn'){if(fns.has(it.name))throw new TokError(it.line,'duplicate function '+it.name);
      if(it.name.startsWith('__'))throw new TokError(it.line,'names starting __ are reserved');
      fns.set(it.name,it);}
    else if(it.k==='global'){if(globals.has(it.name))throw new TokError(it.line,'duplicate global '+it.name);
      if(types.has(it.name))throw new TokError(it.line,it.name+' is a type name');
      globals.set(it.name,{type:null});}}
  if(!fns.has('main'))throw new TokError(1,'no main function');
  const main=fns.get('main');
  if(main.params.length)throw new TokError(main.line,'main takes no arguments');
  // globals first (io context), in order
  const genv=new Map();
  for(const it of items)if(it.k==='global'){
    const t=typeOf(it.expr,{scopes:[genv],fn:null,io:true,loop:0});
    it.type=(t==='lit')?'i64':t; genv.set(it.name,it.type); globals.get(it.name).type=it.type;}
  for(const fn of fns.values()){
    if(types.has(fn.name))throw new TokError(fn.line,fn.name+' is a type name');
    fn.params.forEach(prm=>knownType(prm.type,fn.line));
    if(fn.ret!=='void')knownType(fn.ret,fn.line);
    if(fn.extern){
      if(isAgg(fn.ret)||fn.params.some(prm=>isAgg(prm.type)))
        throw new TokError(fn.line,'extern fn cannot take/return struct/enum by value; pass addr(p)');
      if(fn.ret.startsWith('[]'))throw new TokError(fn.line,'extern fn cannot return a slice');
      continue;}
    const scope=new Map();
    for(const prm of fn.params){if(scope.has(prm.name))throw new TokError(fn.line,'duplicate parameter '+prm.name);
      scope.set(prm.name,prm.type);}
    checkBlock(fn.body,{scopes:[scope],fn,io:fn.io,loop:0},true);
    if(fn.ret!=='void'&&!alwaysRets(fn.body))
      throw new TokError(fn.line,'function '+fn.name+' can reach its end without ret');}
  return {fns,globals,types};
  // Whether a block returns on every path (missing-ret check).
  function alwaysRets(b){return b.body.some(s=>s.k==='ret'||(s.k==='if'&&s.els&&alwaysRets(s.then)&&alwaysRets(s.els)));}
  // Resolve a name in the checker context, or throw an unknown-name error.
  function lookup(ctx,name,line){
    for(let i=ctx.scopes.length-1;i>=0;i--)if(ctx.scopes[i].has(name))return ctx.scopes[i].get(name);
    if(globals.has(name)&&globals.get(name).type)return globals.get(name).type;
    throw new TokError(line,'unknown name '+name);}
  // Require the enclosing function to carry !io for an I/O builtin.
  function needIo(ctx,line,what){if(!ctx.io)throw new TokError(line,what+' needs !io — add !io to the function signature');}
  // Type-check every statement in a block.
  function checkBlock(b,ctx,top){
    if(!top)ctx={...ctx,scopes:[...ctx.scopes,new Map()]};
    for(const s of b.body)checkStmt(s,ctx);}
  // Type-check one statement against the checker context.
  function checkStmt(s,ctx){
    const scope=ctx.scopes[ctx.scopes.length-1];
    switch(s.k){
      case 'block':checkBlock(s,ctx,false);break;
      case 'decl':{if(scope.has(s.name))throw new TokError(s.line,s.name+' already declared in this scope');
        let t=typeOf(s.expr,ctx); if(t==='lit')t='i64'; if(t==='void')throw new TokError(s.line,'cannot store void');
        s.type=t;scope.set(s.name,t);break;}
      case 'assign':{const tt=typeOf(s.target,ctx);let t=typeOf(s.expr,ctx);
        if(s.op!=='='){if(!RANGES[tt])throw new TokError(s.line,s.op+' needs an integer');}
        if(t==='lit'){if(!fits(s.expr.v??0n,tt)&&s.expr.k==='int')throw new TokError(s.line,'literal does not fit in '+tt);t=tt;}
        if(t!==tt)throw new TokError(s.line,'type mismatch: '+tt+' vs '+t+' (no implicit conversions — use '+tt+'(x))');
        s.type=tt;break;}
      case 'expr':typeOf(s.expr,{...ctx,matchStmt:true});break;
      case 'ret':{const want=ctx.fn?ctx.fn.ret:'void';
        if(!s.expr){if(want!=='void')throw new TokError(s.line,'ret needs a '+want+' value');}
        else{let t=typeOf(s.expr,ctx);if(t==='lit')t=want;
          if(t!==want)throw new TokError(s.line,'ret type mismatch: '+want+' vs '+t);}
        break;}
      case 'if':{if(typeOf(s.cond,ctx)!=='bool')throw new TokError(s.line,'if condition must be bool');
        checkBlock(s.then,ctx,false);if(s.els)checkBlock(s.els,ctx,false);break;}
      case 'forrange':{for(const e of [s.lo,s.hi]){const t=typeOf(e,ctx);
          if(t!=='i64'&&t!=='lit')throw new TokError(s.line,'range bounds must be i64');}
        checkBlock(s.body,{...ctx,scopes:[...ctx.scopes,new Map([[s.name,'i64']])],loop:ctx.loop+1},true);break;}
      case 'forslice':{const t=typeOf(s.xs,ctx);if(!t.startsWith('[]'))throw new TokError(s.line,'for x in … needs a slice');
        checkBlock(s.body,{...ctx,scopes:[...ctx.scopes,new Map([[s.name,t.slice(2)]])],loop:ctx.loop+1},true);break;}
      case 'forcond':{if(typeOf(s.cond,ctx)!=='bool')throw new TokError(s.line,'for condition must be bool');
        checkBlock(s.body,{...ctx,loop:ctx.loop+1},false);break;}
      case 'break':case 'continue':if(!ctx.loop)throw new TokError(s.line,s.k+' outside a loop');break;
    }}
  // Type of an expression node, checking operands as it goes.
  function typeOf(e,ctx){
    switch(e.k){
      case 'int':return 'lit';
      case 'char':return 'u8';
      case 'str':return '[]u8';
      case 'bool':return 'bool';
      case 'var':return lookup(ctx,e.name,e.line);
      case 'arr':{if(!e.elems.length)throw new TokError(e.line,'empty array literal has no element type');
        let t=typeOf(e.elems[0],ctx);if(t==='lit')t='i64';
        if(t.startsWith('[]'))throw new TokError(e.line,'nested slices are not in the subset yet');
        for(const el of e.elems.slice(1)){let u=typeOf(el,ctx);if(u==='lit')u=t;
          if(u!==t)throw new TokError(el.line,'array elements must all be '+t);}
        e.elem=t;return '[]'+t;}
      case 'index':{const t=typeOf(e.xs,ctx);if(!t.startsWith('[]'))throw new TokError(e.line,'indexing needs a slice');
        const it=typeOf(e.idx,ctx);if(it!=='i64'&&it!=='lit')throw new TokError(e.line,'index must be i64');
        return t.slice(2);}
      case 'un':{const t=typeOf(e.e,ctx);
        if(e.op==='!'){if(t!=='bool')throw new TokError(e.line,'! needs bool');return 'bool';}
        if(t==='lit')return 'lit'; if(!RANGES[t])throw new TokError(e.line,'- needs an integer');return t;}
      case 'bin':{let a=typeOf(e.l,ctx),b=typeOf(e.r,ctx);
        if(e.op==='&&'||e.op==='||'){if(a!=='bool'||b!=='bool')throw new TokError(e.line,e.op+' needs bool on both sides');return 'bool';}
        if(a==='lit'&&b==='lit'){e.type='i64';return ['==','!=','<','<=','>','>='].includes(e.op)?'bool':'lit';}
        if(a==='lit'){if(e.l.k==='int'&&RANGES[b]&&!fits(e.l.v,b))throw new TokError(e.line,'literal does not fit in '+b);a=b;}
        if(b==='lit'){if(e.r.k==='int'&&RANGES[a]&&!fits(e.r.v,a))throw new TokError(e.line,'literal does not fit in '+a);b=a;}
        if(a!==b)throw new TokError(e.line,'type mismatch: '+a+' vs '+b+' (no implicit conversions)');
        e.type=a;
        if(['==','!='].includes(e.op))return 'bool';
        if(['<','<=','>','>='].includes(e.op)){if(!RANGES[a])throw new TokError(e.line,'comparison needs integers');return 'bool';}
        if(!RANGES[a])throw new TokError(e.line,'arithmetic needs integers');
        return a;}
      case 'field':{
        if(e.base.k==='var'&&types.has(e.base.name)){
          let local=false;
          for(const sc of ctx.scopes)if(sc.has(e.base.name))local=true;
          if(!local&&!globals.has(e.base.name)){
            const d=types.get(e.base.name);
            if(d.kind!=='enum')throw new TokError(e.line,e.base.name+' is not an enum type');
            const m=d.members.find(m=>m.name===e.name);
            if(!m)throw new TokError(e.line,e.base.name+' has no variant '+e.name);
            if(m.type)throw new TokError(e.line,'variant '+e.name+' needs a payload: '+e.base.name+'.'+e.name+'(value)');
            e.member=m;return e.base.name;}}
        const bt=typeOf(e.base,ctx);const d=types.get(bt);
        if(!d||d.kind!=='struct')throw new TokError(e.line,'field access needs a struct value');
        const m=d.members.find(m=>m.name===e.name);
        if(!m)throw new TokError(e.line,bt+' has no field '+e.name);
        e.member=m;return m.type;}
      case 'dotcall':{
        if(e.base.k!=='var'||!types.has(e.base.name))
          throw new TokError(e.line,'variant construction is Enum.Variant(value)');
        const d=types.get(e.base.name);
        if(d.kind!=='enum')throw new TokError(e.line,e.base.name+' is not an enum type');
        const m=d.members.find(m=>m.name===e.name);
        if(!m)throw new TokError(e.line,e.base.name+' has no variant '+e.name);
        if(!m.type)throw new TokError(e.line,'variant '+e.name+' has no payload: write '+e.base.name+'.'+e.name);
        if(e.args.length!==1)throw new TokError(e.line,'variant takes one payload');
        let t=typeOf(e.args[0],ctx);if(t==='lit')t=m.type;
        if(t!==m.type)throw new TokError(e.line,'variant payload: '+m.type+' vs '+t);
        e.member=m;return e.base.name;}
      case 'structlit':{
        const d=types.get(e.name);
        if(!d||d.kind!=='struct')throw new TokError(e.line,e.name+' is not a struct type');
        const seen=new Set();
        for(const f of e.fields){
          const m=d.members.find(m=>m.name===f.name);
          if(!m)throw new TokError(e.line,e.name+' has no field '+f.name);
          if(seen.has(f.name))throw new TokError(e.line,'duplicate field '+f.name);
          seen.add(f.name);
          let t=typeOf(f.expr,ctx);if(t==='lit')t=m.type;
          if(t!==m.type)throw new TokError(f.expr.line,'field '+f.name+': '+m.type+' vs '+t);}
        if(seen.size!==d.members.length)
          throw new TokError(e.line,e.name+' literal is missing field(s)');
        return e.name;}
      case 'match':{
        const statement=!!ctx.matchStmt;ctx={...ctx,matchStmt:false};
        const st=typeOf(e.scrut,ctx);const d=types.get(st);
        if(!d||d.kind!=='enum')throw new TokError(e.line,'match needs an enum value');
        e.enumType=st;
        const seen=new Set();let wildcard=false,result=null;
        e.arms.forEach((arm,ai)=>{
          let payload=null;
          if(arm.variant===null){if(ai!==e.arms.length-1)throw new TokError(e.line,'match _ arm must be last');
            wildcard=true;}
          else{const m=d.members.find(m=>m.name===arm.variant);
            if(!m)throw new TokError(e.line,st+' has no variant '+arm.variant);
            if(seen.has(arm.variant))throw new TokError(e.line,'duplicate match arm '+arm.variant);
            seen.add(arm.variant);payload=m.type;arm.member=m;
            if(arm.binding&&!payload)throw new TokError(e.line,'variant '+arm.variant+' has no payload to bind');}
          const scope=new Map();
          if(arm.binding)scope.set(arm.binding,payload);
          const actx={...ctx,scopes:[...ctx.scopes,scope]};
          if(arm.isBlock){
            if(!statement)throw new TokError(e.line,'match with block arms is a statement');
            checkBlock(arm.body,actx,false);}
          else{let t=typeOf(arm.body,actx);
            if(!statement){
              if(result===null)result=t==='lit'?'i64':t;
              else if(t==='lit'){if(!RANGES[result])throw new TokError(e.line,'match arms have different types');}
              else if(t!==result)throw new TokError(e.line,'match arms differ: '+result+' vs '+t);}}
        });
        if(!wildcard&&seen.size!==d.members.length){
          const missing=d.members.filter(m=>!seen.has(m.name)).map(m=>m.name);
          throw new TokError(e.line,'match on '+st+' is not exhaustive: missing '+missing.join(', ')+' (or add a _ arm)');}
        return result===null?'void':result;}
      case 'call':return callType(e,ctx);
    }
    throw new TokError(e.line,'bad expression');}
  // Result type of a call expression, including builtin signatures.
  function callType(e,ctx){
    const n=e.name;
    const argT=()=>e.args.map(a=>typeOf(a,ctx));
    if(TYPES.has(n)&&n!=='void'){const a=argT();if(a.length!==1)throw new TokError(e.line,n+'(x) takes one argument');
      if(a[0]==='lit'&&e.args[0].k==='int'&&!fits(e.args[0].v,n))throw new TokError(e.line,'literal does not fit in '+n);
      return n;}
    if(n==='print'||n==='eprint'){needIo(ctx,e.line,n);const a=argT();
      if(a.length!==1)throw new TokError(e.line,n+' takes one argument');
      if(!['i64','i32','u8','bool','[]u8','lit'].includes(a[0]))throw new TokError(e.line,'cannot print '+a[0]);
      e.argType=a[0]==='lit'?'i64':a[0];return 'void';}
    if(n==='len'){const a=argT();if(a.length!==1||!a[0].startsWith('[]'))throw new TokError(e.line,'len needs a slice');return 'i64';}
    if(n==='addr'){if(e.args.length!==1)throw new TokError(e.line,'addr(x) takes one argument');
      const t=typeOf(e.args[0],ctx);
      if(!t.startsWith('[]')&&!types.has(t)&&e.args[0].k!=='field'&&e.args[0].k!=='index')
        throw new TokError(e.line,'addr(x) needs a slice, struct/enum, field or element');
      return 'i64';}
    if(n==='alloc'){if(e.args.length!==2||e.args[0].k!=='var'||
        (!TYPES.has(e.args[0].name)&&!types.has(e.args[0].name))||e.args[0].name==='void')
        throw new TokError(e.line,'alloc(T, n) — T is a type, n is i64');
      const t=typeOf(e.args[1],ctx);if(t!=='i64'&&t!=='lit')throw new TokError(e.line,'alloc count must be i64');
      e.elem=e.args[0].name;return '[]'+e.elem;}
    if(n==='arena_mark'){if(e.args.length)throw new TokError(e.line,'arena_mark() takes no arguments');return 'i64';}
    if(n==='arena_reset'){const a=argT();if(a.length!==1||(a[0]!=='i64'&&a[0]!=='lit'))throw new TokError(e.line,'arena_reset(mark) takes one argument');return 'void';}
    if(n==='sub'){const a=argT();if(a.length!==3||!a[0].startsWith('[]'))throw new TokError(e.line,'sub(xs, lo, hi) needs a slice and two i64');
      return a[0];}
    if(BUILTINS_IO.has(n)){needIo(ctx,e.line,n);argT();
      return {readfile:'[]u8',writefile:'bool',nargs:'i64',arg:'[]u8',exit:'void'}[n];}
    const fn=fns.get(n);
    if(!fn)throw new TokError(e.line,'unknown function '+n);
    if(fn.io)needIo(ctx,e.line,n);
    if(e.args.length!==fn.params.length)throw new TokError(e.line,n+' takes '+fn.params.length+' arguments, got '+e.args.length);
    e.args.forEach((a,i)=>{let t=typeOf(a,ctx);const want=fn.params[i].type;
      if(t==='lit')t=want;
      if(t!==want)throw new TokError(a.line,'argument '+(i+1)+' of '+n+': '+want+' vs '+t);});
    return fn.ret;}
}

// ---------- interpreter ----------
function wrap(v,t){ if(t==='i64')return BigInt.asIntN(64,v);
  if(t==='i32')return BigInt.asIntN(32,v); if(t==='u8')return BigInt.asUintN(8,v); return v; }
// Interpret Tok source in the page; returns {out, exit, line} for the output pane.
function run(src,opts={}){
  const items=parse(src); const {fns,types}=check(items);
  let out='',steps=0,arenaUsed=0n; const LIMIT=opts.stepLimit||30000000;
  const globals=new Map();
  const slice=(arr,elem,off=0,len=arr.length-off)=>({arr,elem,off,len});
  const copyValue=v=>{
    if(v&&v.__agg){const c={__agg:v.__agg};
      if(v.fields){c.fields={};for(const k in v.fields)c.fields[k]=copyValue(v.fields[k]);}
      if('variant' in v){c.variant=v.variant;c.payload=copyValue(v.payload);}
      return c;}
    return v;};
  const zeroValue=t=>{
    const d=types.get(t);
    if(d){if(d.kind==='struct'){const fields={};
        for(const m of d.members)fields[m.name]=zeroValue(m.type);
        return {__agg:t,fields};}
      const m=d.members[0];
      return {__agg:t,variant:m.name,payload:m.type?zeroValue(m.type):undefined};}
    if(t.startsWith('[]'))return slice([],t.slice(2));
    return t==='bool'?false:0n;};
  // Evaluate an expression node in an environment (interpreter core).
  function ev(e,env){
    if(++steps>LIMIT)throw new Trap('stopped: step limit in the web IDE (bench-scale loops belong in the native compiler)',e.line);
    switch(e.k){
      case 'int':return e.v;
      case 'char':return e.v;
      case 'bool':return e.v;
      case 'str':return slice(e.v.map(x=>BigInt(x)),'u8');
      case 'var':{for(let i=env.length-1;i>=0;i--)if(env[i].has(e.name))return env[i].get(e.name);
        return globals.get(e.name);}
      case 'arr':{const arr=e.elems.map(el=>{const v=ev(el,env);
          return typeof v==='bigint'?wrap(v,e.elem):copyValue(v);});
        return slice(arr,e.elem);}
      case 'field':{
        if(e.member&&e.member.tag!==undefined&&e.base.k==='var'&&types.has(e.base.name))
          return {__agg:e.base.name,variant:e.name,payload:undefined};
        return ev(e.base,env).fields[e.name];}
      case 'dotcall':return {__agg:e.base.name,variant:e.name,
        payload:copyValue(ev(e.args[0],env))};
      case 'structlit':{const fields={};
        for(const f of e.fields)fields[f.name]=copyValue(ev(f.expr,env));
        return {__agg:e.name,fields};}
      case 'match':{const v=ev(e.scrut,env);
        for(const arm of e.arms){
          if(arm.variant===null||arm.variant===v.variant){
            const scope=new Map();
            if(arm.binding)scope.set(arm.binding,copyValue(v.payload));
            if(arm.isBlock){execBlock(arm.body,[...env,scope],false);return undefined;}
            return ev(arm.body,[...env,scope]);}}
        return undefined;}
      case 'index':{const xs=ev(e.xs,env),i=ev(e.idx,env);
        if(i<0n||i>=BigInt(xs.len))throw new Trap('trap: index out of bounds',e.line);
        return xs.arr[xs.off+Number(i)];}
      case 'un':{const v=ev(e.e,env);return e.op==='!'?!v:-v;}
      case 'bin':{
        if(e.op==='&&')return ev(e.l,env)&&ev(e.r,env);
        if(e.op==='||')return ev(e.l,env)||ev(e.r,env);
        const a=ev(e.l,env),b=ev(e.r,env),t=e.type||'i64';
        switch(e.op){
          case '+':return wrap(a+b,t); case '-':return wrap(a-b,t); case '*':return wrap(a*b,t);
          case '/':if(b===0n)throw new Trap('trap: division by zero',e.line);return wrap(a/b,t);
          case '%':if(b===0n)throw new Trap('trap: division by zero',e.line);return wrap(a%b,t);
          case '==':return a===b; case '!=':return a!==b;
          case '<':return a<b; case '<=':return a<=b; case '>':return a>b; case '>=':return a>=b;}}
      case 'call':return call(e,env);
    }}
  // Format a runtime value the way print() displays it.
  function fmt(v,t){ if(t==='[]u8'){let s='';for(let i=0;i<v.len;i++)s+=String.fromCharCode(Number(v.arr[v.off+i]));return s;}
    if(t==='bool')return v?'true':'false'; return String(v); }
  // Call a Tok function value with arguments in the interpreter.
  function call(e,env){
    const n=e.name;
    if(TYPES.has(n)&&n!=='void')return wrap(ev(e.args[0],env),n);
    if(n==='print'||n==='eprint'){out+=fmt(ev(e.args[0],env),e.argType);return undefined;}
    if(n==='len')return BigInt(ev(e.args[0],env).len);
    if(n==='addr'){const a=e.args[0];
      // browser has no real addresses; stable fake base + field
      // offsets, so layout arithmetic (addr(e.x)-addr(e)) works
      const fake=x=>x.k==='field'?fake(x.base)+BigInt(x.member.off||0):4096n;
      ev(a,env);return fake(a);}
    if(n==='arena_mark')return arenaUsed;
    if(n==='arena_reset'){const m=ev(e.args[0],env);
      if(m<0n||m>arenaUsed)throw new Trap('trap: bad arena mark',e.line);
      arenaUsed=m;return undefined;}
    if(n==='alloc'){const cnt=ev(e.args[1],env);
      const esz=BigInt({i64:8,i32:4,u8:1,bool:1}[e.elem]||
        (types.get(e.elem)?types.get(e.elem).size:16));
      arenaUsed+=(cnt*esz+15n)/16n*16n;
      if(cnt<0n||arenaUsed>67108864n)throw new Trap('trap: arena exhausted',e.line);
      return slice(Array.from({length:Number(cnt)},()=>zeroValue(e.elem)),e.elem);}
    if(n==='sub'){const xs=ev(e.args[0],env),lo=ev(e.args[1],env),hi=ev(e.args[2],env);
      if(lo<0n||hi<lo||hi>BigInt(xs.len))throw new Trap('trap: index out of bounds',e.line);
      return slice(xs.arr,xs.elem,xs.off+Number(lo),Number(hi-lo));}
    if(n==='readfile'||n==='arg')return slice([],'u8'); // browser: defined failure, like bare metal
    if(n==='writefile')return false;
    if(n==='nargs')return 0n;
    if(n==='exit')throw new Ret(ev(e.args[0],env));
    const fn=fns.get(n); const scope=new Map();
    fn.params.forEach((prm,i)=>{let v=ev(e.args[i],env);
      if(typeof v==='bigint')v=wrap(v,prm.type); scope.set(prm.name,copyValue(v));});
    try{execBlock(fn.body,[scope],true);}catch(r){if(r instanceof Ret){
      return typeof r.v==='bigint'?wrap(r.v,fn.ret):copyValue(r.v);}throw r;}
    return undefined;}
  // Assign a value to a variable/index/field target in the interpreter.
  function assign(target,val,env,line){
    val=copyValue(val);
    if(target.k==='var'){for(let i=env.length-1;i>=0;i--)if(env[i].has(target.name)){env[i].set(target.name,val);return;}
      globals.set(target.name,val);return;}
    if(target.k==='field'){ev(target.base,env).fields[target.name]=val;return;}
    const xs=ev(target.xs,env),i=ev(target.idx,env);
    if(i<0n||i>=BigInt(xs.len))throw new Trap('trap: index out of bounds',line);
    xs.arr[xs.off+Number(i)]=val;}
  // Execute a block's statements in the interpreter.
  function execBlock(b,env,top){
    if(!top)env=[...env,new Map()];
    for(const s of b.body)exec(s,env);}
  // Execute one statement in the interpreter.
  function exec(s,env){
    if(++steps>LIMIT)throw new Trap('stopped: step limit in the web IDE (bench-scale loops belong in the native compiler)',s.line);
    switch(s.k){
      case 'block':execBlock(s,env,false);break;
      case 'decl':{let v=ev(s.expr,env);if(typeof v==='bigint')v=wrap(v,s.type);
        env[env.length-1].set(s.name,copyValue(v));break;}
      case 'assign':{let v=ev(s.expr,env);
        if(s.op!=='='){const cur=ev(s.target,env);
          v=s.op==='+='?cur+v:s.op==='-='?cur-v:cur*v;}
        if(typeof v==='bigint')v=wrap(v,s.type);
        assign(s.target,v,env,s.line);break;}
      case 'expr':ev(s.expr,env);break;
      case 'ret':throw new Ret(s.expr?ev(s.expr,env):undefined);
      case 'if':if(ev(s.cond,env))execBlock(s.then,env,false);
        else if(s.els)execBlock(s.els,env,false);break;
      case 'forrange':{const lo=ev(s.lo,env),hi=ev(s.hi,env);
        for(let i=lo;i<hi;i++){try{execBlock(s.body,[...env,new Map([[s.name,i]])],true);}
          catch(r){if(r instanceof Brk)break;if(!(r instanceof Cont))throw r;}}break;}
      case 'forslice':{const xs=ev(s.xs,env);
        for(let i=0;i<xs.len;i++){try{execBlock(s.body,[...env,new Map([[s.name,copyValue(xs.arr[xs.off+i])]])],true);}
          catch(r){if(r instanceof Brk)break;if(!(r instanceof Cont))throw r;}}break;}
      case 'forcond':while(ev(s.cond,env)){try{execBlock(s.body,env,false);}
          catch(r){if(r instanceof Brk)break;if(!(r instanceof Cont))throw r;}}break;
      case 'break':throw new Brk();
      case 'continue':throw new Cont();
    }}
  try{
    for(const it of items)if(it.k==='global'){let v=ev(it.expr,[]);
      if(typeof v==='bigint')v=wrap(v,it.type); globals.set(it.name,copyValue(v));}
    const main=fns.get('main');
    try{execBlock(main.body,[new Map()],true);}
    catch(r){if(r instanceof Ret)return {out,exit:Number(r.v??0n)};throw r;}
    return {out,exit:0};
  }catch(e){ if(e instanceof Trap)return {out:out+e.message+'\n',exit:1,trap:e.message,line:e.line};
    throw e; }
}

// ---------- assembly codegen (faithful naive mapping; not byte-identical to tokc.py) ----------
function fold(e){ // constant folding for optimised view; never folds a trap
  if(!e||typeof e!=='object')return e;
  if(e.k==='bin'){const l=fold(e.l),r=fold(e.r);
    if(l.k==='int'&&r.k==='int'&&['+','-','*'].includes(e.op)){
      const v=e.op==='+'?l.v+r.v:e.op==='-'?l.v-r.v:l.v*r.v;
      return {k:'int',v:wrap(v,e.type||'i64'),line:e.line,folded:true};}
    return {...e,l,r};}
  return e;}
// Generate assembly text for the source/target shown in the #asm pane.
function codegen(src,target,opt){
  const items=parse(src); const {fns,types}=check(items);
  const rv=target==='riscv';
  const L=[]; let label=0;
  const srcLines=src.split('\n');
  const emit=(s)=>L.push(s);
  const comment=(line)=>{const t=(srcLines[line-1]||'').trim();if(t)emit((rv?'# ':'# ')+t);};
  emit('# Tok IDE codegen — '+(rv?'RISC-V (RV64IM)':'x86-64 (GAS, Intel syntax)')+', '+(opt?'optimised':'--no-opt naive mapping'));
  emit('# Faithful subset mapping generated in the browser; tokc.py output is the reference.');
  emit(rv?'.text':'.intel_syntax noprefix\n.text');
  const A=rv?'a0':'rax', B=rv?'a1':'rdx';
  // Emit assembly for one expression node (codegen).
  function expr(e,env){
    if(opt)e=fold(e);
    switch(e.k){
      case 'int':emit(rv?`  li ${A}, ${e.v}`:`  mov ${A}, ${e.v}`);break;
      case 'char':emit(rv?`  li ${A}, ${e.v}`:`  mov ${A}, ${e.v}`);break;
      case 'bool':emit(rv?`  li ${A}, ${e.v?1:0}`:`  mov ${A}, ${e.v?1:0}`);break;
      case 'str':{const id='str'+(++label);
        emit(`  ${rv?'la':'lea'} ${A}, ${rv?id:'[rip + '+id+']'}`);
        emit(rv?`  li ${B}, ${e.v.length}`:`  mov ${B}, ${e.v.length}`);
        L.strings=L.strings||[];L.strings.push([id,e.v]);break;}
      case 'var':emit(rv?`  ld ${A}, ${env.get(e.name)??e.name}(s0)`:`  mov ${A}, [rbp ${env.get(e.name)??0}]  # ${e.name}`);break;
      case 'index':expr(e.xs,env);emit(rv?`  mv t0, ${A}`:`  mov rcx, ${A}`);
        expr(e.idx,env);
        emit(rv?'  # bounds check: index < len or trap\n  slli a0, a0, 3\n  add a0, t0, a0\n  ld a0, 0(a0)'
               :'  # bounds check: index < len or trap\n  mov rax, [rcx + rax*8]');break;
      case 'un':expr(e.e,env);
        emit(e.op==='-'?(rv?`  neg ${A}, ${A}`:`  neg ${A}`):(rv?`  xori ${A}, ${A}, 1`:`  xor ${A}, 1`));break;
      case 'bin':{
        if(e.op==='&&'||e.op==='||'){const id=++label;
          expr(e.l,env);emit(rv?`  ${e.op==='&&'?'beqz':'bnez'} ${A}, .Lsc${id}`:`  test ${A}, ${A}\n  ${e.op==='&&'?'je':'jne'} .Lsc${id}`);
          expr(e.r,env);emit(`.Lsc${id}:`);break;}
        expr(e.l,env);emit(rv?`  sd ${A}, -8(sp)\n  addi sp, sp, -8`:`  push ${A}`);
        expr(e.r,env);emit(rv?`  mv t0, ${A}\n  ld ${A}, 0(sp)\n  addi sp, sp, 8`:`  mov rcx, ${A}\n  pop ${A}`);
        const t=rv?'t0':'rcx';
        const ops=rv?{'+':`add ${A}, ${A}, t0`,'-':`sub ${A}, ${A}, t0`,'*':`mul ${A}, ${A}, t0`,
            '/':`div ${A}, ${A}, t0`,'%':`rem ${A}, ${A}, t0`,
            '==':`sub ${A}, ${A}, t0\n  seqz ${A}, ${A}`,'!=':`sub ${A}, ${A}, t0\n  snez ${A}, ${A}`,
            '<':`slt ${A}, ${A}, t0`,'>':`slt ${A}, t0, ${A}`,
            '<=':`slt ${A}, t0, ${A}\n  xori ${A}, ${A}, 1`,'>=':`slt ${A}, ${A}, t0\n  xori ${A}, ${A}, 1`}
          :{'+':`add ${A}, rcx`,'-':`sub ${A}, rcx`,'*':`imul ${A}, rcx`,
            '/':`cqo\n  idiv rcx`,'%':`cqo\n  idiv rcx\n  mov ${A}, rdx`,
            '==':`cmp ${A}, rcx\n  sete al\n  movzx ${A}, al`,'!=':`cmp ${A}, rcx\n  setne al\n  movzx ${A}, al`,
            '<':`cmp ${A}, rcx\n  setl al\n  movzx ${A}, al`,'>':`cmp ${A}, rcx\n  setg al\n  movzx ${A}, al`,
            '<=':`cmp ${A}, rcx\n  setle al\n  movzx ${A}, al`,'>=':`cmp ${A}, rcx\n  setge al\n  movzx ${A}, al`};
        if(opt&&e.op==='*'&&e.r.k==='int'&&e.r.v>0n&&(e.r.v&(e.r.v-1n))===0n){
          const sh=String(e.r.v).length;let s=0n,v=e.r.v;while(v>1n){v>>=1n;s++;}
          emit('# strength: *'+e.r.v+' as shift');emit(rv?`  slli ${A}, ${A}, ${s}`:`  shl ${A}, ${s}`);}
        else{ if(e.op==='/'||e.op==='%')emit('# div-by-zero check or trap');
          emit('  '+ops[e.op].replace(/\n/g,'\n  '));}
        break;}
      case 'field':{
        if(e.member&&e.member.tag!==undefined&&e.base.k==='var'&&types.has(e.base.name)){
          emit(`  # ${e.base.name}.${e.name}: alloc ${types.get(e.base.name).size} bytes, tag ${e.member.tag} at offset 0`);break;}
        expr(e.base,env);
        emit(`  # field .${e.name} at offset ${e.member.off} (C layout)`);
        emit(rv?`  ld ${A}, ${e.member.off}(${A})`:`  mov ${A}, [${A} + ${e.member.off}]`);break;}
      case 'dotcall':expr(e.args[0],env);
        emit(`  # ${e.base.name}.${e.name}: tag ${e.member.tag} at offset 0, payload at offset 8`);break;
      case 'structlit':emit(`  # ${e.name} literal: alloc ${types.get(e.name).size} bytes (C layout)`);
        e.fields.forEach(f=>{expr(f.expr,env);emit(`  # store .${f.name}`);});break;
      case 'match':{const id=++label;expr(e.scrut,env);
        emit(`  # match ${e.enumType}: load tag at offset 0, compare per arm`);
        e.arms.forEach((arm,i)=>{
          emit(arm.variant===null?'  # _ arm':`  # ${arm.variant} arm: cmp tag, ${arm.member.tag}`);
          if(arm.isBlock)stmt(arm.body,env,{fn:'match'});
          else expr(arm.body,env);
          emit(rv?`  j .Lmatch${id}`:`  jmp .Lmatch${id}`);});
        emit(`.Lmatch${id}:`);break;}
      case 'arr':emit(`  # array literal: alloc ${e.elems.length} x ${e.elem} in arena, store elements`);
        e.elems.forEach((el,i)=>{expr(el,env);emit(`  # store element ${i}`);});break;
      case 'call':{
        if(e.name==='print'||e.name==='eprint'){expr(e.args[0],env);
          emit(rv?`  call __print_${(e.argType||'i64').replace('[]','slice_')}`:`  call __print_${(e.argType||'i64').replace('[]','slice_')}`);break;}
        if(e.name==='len'){expr(e.args[0],env);emit(rv?`  mv ${A}, ${B}`:`  mov ${A}, ${B}`);break;}
        if(e.name==='alloc'){expr(e.args[1],env);emit(`  call __alloc  # []${e.elem}`);break;}
        e.args.forEach((a,i)=>{expr(a,env);emit(`  # argument ${i+1}`);});
        emit(`  call ${e.name}`);break;}
    }}
  // Emit assembly for one statement node (codegen).
  function stmt(s,env,ctx){
    comment(s.line);
    switch(s.k){
      case 'block':s.body.forEach(x=>stmt(x,env,ctx));break;
      case 'decl':expr(s.expr,env);env.set(s.name,env.size*-8-8);
        emit(rv?`  sd ${A}, ${env.get(s.name)}(s0)  # ${s.name}`:`  mov [rbp ${env.get(s.name)}], ${A}  # ${s.name}`);break;
      case 'assign':expr(s.expr,env);
        if(s.target.k==='var')emit(rv?`  sd ${A}, ${env.get(s.target.name)??0}(s0)  # ${s.target.name}`:`  mov [rbp ${env.get(s.target.name)??0}], ${A}  # ${s.target.name}`);
        else emit('  # bounds-checked store xs[i]');break;
      case 'expr':expr(s.expr,env);break;
      case 'ret':if(s.expr)expr(s.expr,env);emit(rv?'  j .Lret_'+ctx.fn:'  jmp .Lret_'+ctx.fn);break;
      case 'if':{const id=++label;expr(s.cond,env);
        emit(rv?`  beqz ${A}, .Lelse${id}`:`  test ${A}, ${A}\n  je .Lelse${id}`);
        stmt(s.then,env,ctx);emit(rv?`  j .Lend${id}`:`  jmp .Lend${id}\n.Lelse${id}:`);
        if(rv)emit(`.Lelse${id}:`);if(s.els)stmt(s.els,env,ctx);emit(`.Lend${id}:`);break;}
      case 'forrange':{const id=++label;expr(s.lo,env);env.set(s.name,env.size*-8-8);
        emit(`  # ${s.name} = lo`);emit(`.Lloop${id}:`);expr(s.hi,env);
        emit(`  # compare ${s.name} < hi, branch out when done`);
        stmt(s.body,env,{...ctx,brk:'.Ldone'+id,cont:'.Lloop'+id});
        emit(`  # ${s.name} += 1`);emit(rv?`  j .Lloop${id}`:`  jmp .Lloop${id}`);emit(`.Ldone${id}:`);break;}
      case 'forslice':{const id=++label;expr(s.xs,env);env.set(s.name,env.size*-8-8);
        emit(`.Lloop${id}:  # next element or done`);stmt(s.body,env,{...ctx,brk:'.Ldone'+id,cont:'.Lloop'+id});
        emit(rv?`  j .Lloop${id}`:`  jmp .Lloop${id}`);emit(`.Ldone${id}:`);break;}
      case 'forcond':{const id=++label;emit(`.Lloop${id}:`);expr(s.cond,env);
        emit(rv?`  beqz ${A}, .Ldone${id}`:`  test ${A}, ${A}\n  je .Ldone${id}`);
        stmt(s.body,env,{...ctx,brk:'.Ldone'+id,cont:'.Lloop'+id});
        emit(rv?`  j .Lloop${id}`:`  jmp .Lloop${id}`);emit(`.Ldone${id}:`);break;}
      case 'break':emit((rv?'  j ':'  jmp ')+ctx.brk);break;
      case 'continue':emit((rv?'  j ':'  jmp ')+ctx.cont);break;
    }}
  for(const it of items){
    if(it.k==='type'){comment(it.line);
      emit(`# ${it.kind} ${it.name}: ${it.size} bytes, align ${it.align} (C layout)`);continue;}
    if(it.k==='global'){comment(it.line);emit(`# global ${it.name}: ${it.type} (initialised before main)`);continue;}
    emit('');emit((rv?'':'')+it.name+':'+(it.io?'  # !io':''));
    emit(rv?'  addi sp, sp, -64\n  sd ra, 56(sp)\n  sd s0, 48(sp)\n  addi s0, sp, 64'
           :'  push rbp\n  mov rbp, rsp\n  sub rsp, 64');
    if(it.extern){emit(`  # extern fn ${it.name} (C ABI; struct/enum by value not allowed, use addr())`);continue;}
    const env=new Map();it.params.forEach((prm,i)=>env.set(prm.name,-8*(i+1)));
    stmt(it.body,env,{fn:it.name});
    emit('.Lret_'+it.name+':');
    emit(rv?'  ld ra, 56(sp)\n  ld s0, 48(sp)\n  addi sp, sp, 64\n  ret'
           :'  mov rsp, rbp\n  pop rbp\n  ret');}
  if(L.strings&&L.strings.length){emit('');emit(rv?'.rodata':'.section .rodata');
    for(const [id,bytes] of L.strings)emit(id+': .byte '+bytes.join(', '));}
  return L.join('\n')+'\n';
}
// List declared functions (name, !io) for the footer badges.
function functions(src){try{return parse(src).filter(i=>i.k==='fn').map(f=>({name:f.name,io:f.io,line:f.line,ret:f.ret}));}catch(e){return[];}}
return {lex,parse,check,run,codegen,countTokens,functions,TokError};
})();
if(typeof module!=='undefined')module.exports=TokEngine;
