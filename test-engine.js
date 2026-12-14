const E=require(__dirname+'/tok-engine.js');
const fs=require('fs');
let pass=0,fail=0;
const expected={hello:'hello from tok\n',fib:'0 1 1 2 3 5 8 13 21 34 55 \nsum=42\n',
fizzbuzz:'1\n2\nFizz\n4\nBuzz\nFizz\n7\n8\nFizz\nBuzz\n11\nFizz\n13\n14\nFizzBuzz\n',
primes:'2 3 5 7 11 13 17 19 23 29 31 37 41 43 47 \ncount=15\n',
strings:'assembly len=8 vowels=2\nreversed=ylbmessa\n',structs:'home 7 21\n'};
for(const [n,exp] of Object.entries(expected)){
  const src=fs.readFileSync(`${__dirname}/../tok-lang/examples/${n}.tok`,'utf8');
  const r=E.run(src);
  if(r.out===exp&&r.exit===0){pass++;console.log('ok',n)}else{fail++;console.log('FAIL',n,JSON.stringify(r))}
  for(const t of ['riscv','x86_64'])for(const o of [true,false]){
    const a=E.codegen(src,t,o); if(a.length>100&&a.includes('main:'))pass++;else{fail++;console.log('FAIL asm',n,t,o)}}
}
// bench reduced
let bench=fs.readFileSync(__dirname+'/../tok-lang/examples/bench.tok','utf8').replace('200000','2000');
let r=E.run(bench); console.log('bench2000',r); r.out==='8380416000\n'?pass++:fail++;
// error/trap cases
const cases=[
 ['fn main() !io { print(1/0) }','trap: division by zero'],
 ['fn main() !io { xs:=[1,2] print(xs[5]) }','trap: index out of bounds'],
 ['fn f() { print(1) } fn main() !io { f() }','needs !io'],
 ['fn main() !io { x:i64 = 1 }','expected'],
 ['fn main() !io { a:=1 b:=u8(2) print(a+b) }','no implicit conversions'],
 ['fn main() !io { x:=9223372036854775807 print(x+1) print("\\n") }','-9223372036854775808\n'],
 ['g:=40 fn main() !io { print(g+2) }','42'],
 ['fn main() !io { x:=300 print(u8(x)) }','44'],
 ['fn main() !io { s:=sub("hello",1,3) print(s) }','el'],
 ['fn main() !io { print(readfile("x")) print(nargs()) }','0'],
 ['fn main() !io { x:=u8(200) x+=100 print(x) }','44'],
 ['fn main() !io { x:=1 if true { x:=2 print(x) } print(x) }','21'],
 ['fn main() !io { xs:=["ada","grace"] print(len(xs)) }','nested slices'],
 ['enum E{A,B} fn main() !io { e:=E.A print(match e { A => 1 }) }','not exhaustive'],
 ['struct P{x:i64,y:i64} fn main() !io { p:=P{x:1} print(p.x) }','missing field'],
 ['struct P{x:i64} fn main() !io { p:=P{x:3} q:=p q.x=9 print(p.x) print(q.x) }','39'],
];
for(const [src,exp] of cases){
  try{const r=E.run(src); const got=r.out;
    if(exp===null||got.includes(exp)){pass++;console.log('ok case',JSON.stringify(got))}else{fail++;console.log('FAIL case',src,JSON.stringify(r))}}
  catch(e){ if(exp&&e.message.includes(exp)){pass++;console.log('ok err',e.message)}else{fail++;console.log('FAIL err',src,e.message)} }
}
console.log(pass+' passed, '+fail+' failed');
