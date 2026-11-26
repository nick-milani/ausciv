// Saved battles. The sim is deterministic, so a save is the player's orders, each stamped with the tick it was given
// at ({at, cmd}: issued between sim steps, when sim.tick === at), and the tick reached. Restoring builds the same
// scenario, with the same AI and mission controllers, and replays the orders step by step up to that tick.
//
//   for (const done of replaySteps(sim, issue, save.log, save.tick, onOrder)) { ... }   done: 0..1, a slice at a time
//
// `issue` is the sim's own issue (not a logging wrapper); onOrder(entry) sees each order as it is replayed.

export function* replaySteps(sim, issue, log, tick, onOrder = () => {}, slice = 200) {
  let k = 0;
  const due = () => { while (k < log.length && log[k].at === sim.tick) { issue(structuredClone(log[k].cmd)); onOrder(log[k]); k++; } };
  while (sim.tick < tick) {
    for (let n = 0; n < slice && sim.tick < tick; n++) { due(); sim.step(); }
    yield sim.tick / tick;
  }
  due(); // orders given at the saved moment itself: issued, not yet carried out
  yield 1;
}
