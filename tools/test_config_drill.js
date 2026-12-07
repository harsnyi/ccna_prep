/* Tests for js/config-drill.js. Run: node tools/test_config_drill.js */
const assert = require("assert");
const path = require("path");
global.window = { CCNA: { DRILLS: {}, esc: String, shuffle: (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((x) => x[1]) } };
require(path.join(__dirname, "../js/config-drill.js"));
const { DRILLS, configDrill: { createSession, grade } } = window.CCNA;
const BAD = /^%|rejected|^Bad|^\(/;

// Every generated task: the model solution runs cleanly and passes; doing nothing fails.
for (const [k, d] of Object.entries(DRILLS)) for (const t of d.tasks) for (let i = 0; i < 300; i++) {
  const task = t(), s = createSession(task);
  assert(grade(task, s).length, `${k}: empty answer passes: ${task.goals}`);
  task.solution.forEach((l) => { const out = s.exec(l); assert(!BAD.test(out) || /Creating vlan/.test(out), `${k}: "${l}" → ${out}`); });
  assert.deepStrictEqual(grade(task, s), [], k);
}

const ifs = ["g0/1", "g0/2", "g0/3"];
const run = (o, lines) => { const s = createSession({ kind: "l2", host: "X", ifs, ...o }); return { s, out: lines.map((l) => s.exec(l)) }; };
const same = (o, solution, lines) => { const task = { kind: "l2", host: "X", ifs, ...o, solution }; return grade(task, run(task, lines).s); };

// Abbreviations, spacing, case, ranges, commands from sub-modes, fixing a mistake
const trunk = ["conf t", "interface range g0/1 - 2", "switchport mode trunk", "switchport trunk allowed vlan 10,20,30"];
assert.deepStrictEqual(same({}, trunk, ["conf t", "INT gig 0/1", "sw m t", "sw t a v 10", "sw tr al vl add 20,30", "int GigabitEthernet0/2", "sw mo ac", "sw mo tr", "sw tr all vlan 10,20,30"]), []);
assert.deepStrictEqual(same({}, trunk, ["conf t", "int ra g0/1-2", "sw m t", "sw t a v 30,10,20", "end"]), []);
assert.deepStrictEqual(same({}, trunk, ["conf t", "int range g0/1 , g0/2", "sw m t", "sw t a v 10,20,30"]), []);
assert.strictEqual(same({}, trunk, ["conf t", "int g0/1", "sw m t", "sw t a v 10,20,30"]).length, 2);

// IOS-style errors
assert(/Ambiguous/.test(run({}, ["conf t", "i g0/1"]).out[1]));
assert(/Ambiguous/.test(run({}, ["conf t", "int g0/1", "sp 100"]).out[2]));
assert(/Incomplete/.test(run({}, ["conf t", "int g0/1", "switchport access vlan"]).out[2]));
assert(/Hint: that's a configuration command/.test(run({}, ["hostname R1"]).out[0]));
assert(/rejected/.test(run({ kind: "l3" }, ["conf t", "int g0/1", "switchport mode trunk"]).out[2]));
assert(/Invalid/.test(run({}, ["conf t", "int g0/1", "switchport trunk encapsulation dot1q"]).out[2]));
assert(/Inconsistent/.test(run({ kind: "router" }, ["conf t", "ip route 10.0.0.1 255.255.255.0 10.1.1.1"]).out[1]));
assert(/Bad mask/.test(run({ kind: "router" }, ["conf t", "int g0/1", "ip address 10.0.0.0 255.255.255.0"]).out[2]));
assert(/only allowed if/.test(run({ kind: "router" }, ["conf t", "int g0/1.10", "ip address 10.0.0.1 255.255.255.0"]).out[2]));
assert(/doesn't exist/.test(run({}, ["conf t", "int g0/9"]).out[1]));
assert(/Invalid/.test(run({ kind: "router" }, ["conf t", "int g0/1", "switchport mode access"]).out[2]));

// Negation, do, prompts
const r = run({ kind: "router" }, ["conf t", "int g0/1", "ip add 10.0.0.1 255.255.255.0", "no ip address", "no sh", "do sh run"]);
assert(r.out.every((x) => !BAD.test(x)), r.out.join("\n"));
assert(!/10\.0\.0\.1/.test(r.out[5]) && r.s.prompt() === "X(config-if)#");
assert.strictEqual(run({}, ["conf t", "hostname SW9", "vlan 10"]).s.prompt(), "SW9(config-vlan)#");

// OSPF is graded by effect
const net = { kind: "router", setup: ["conf t", "int g0/1", "ip address 10.0.1.1 255.255.255.0", "int g0/2", "ip address 10.0.2.1 255.255.255.0", "int g0/3", "ip address 203.0.113.1 255.255.255.0"] };
const base = ["conf t", "router ospf 1", "network 10.0.1.0 0.0.0.255 area 0", "network 10.0.2.0 0.0.0.255 area 0", "passive-interface g0/1"];
assert.deepStrictEqual(same(net, base, ["conf t", "router ospf 1", "net 10.0.0.0 0.0.255.255 a 0", "passive-interface default", "no passive-interface g0/2"]), []);
assert.deepStrictEqual(same(net, base, ["conf t", "int range g0/1-2", "ip ospf 1 area 0", "router ospf 1", "pass g0/1"]), []);
assert(same(net, base, ["conf t", "router ospf 1", "network 0.0.0.0 255.255.255.255 area 0", "pass g0/1"]).some((x) => /wasn't asked for/.test(x)));
assert(/wildcard/.test(run(net, ["conf t", "router ospf 1", "network 10.0.1.0 255.255.255.0 area 0"]).out[2]));

// Help and Tab
const h = run({}, ["conf t", "int g0/1"]).s;
assert.strictEqual(h.complete("switchp"), "switchport ");
assert(/trunk/.test(h.help("switchport mode ")) && /<vlan>/.test(h.help("switchport access vlan ")));
console.log("config drill: all tests passed");
