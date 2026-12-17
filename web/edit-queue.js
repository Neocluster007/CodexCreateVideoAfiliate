// The dashboard contains only verified files. Resolve their highlight indices once
// per output change, so rendering a highlight twice never advances the plan twice.
const editCounts = new Map();
async function finishedCount(p, clips, getProject) {
  if (clips.length < 2) return clips.length;
  const key = [p.revision, ...clips.map((c) => c.path)].join("/");
  const cached = editCounts.get(p.id);
  if (cached?.key === key) return cached.count;
  const detail = await getProject(p.id);
  const files = new Set(clips.map((c) => c.path));
  const indices = detail.outputs
    .filter((o) => o.revision === p.revision && files.has(o.path))
    .map((o) => o.index);
  const count = new Set(indices).size;
  editCounts.set(p.id, { key, count });
  return count;
}

async function buildEditQueue(data, getProject) {
  const sources = new Map();
  const files = new Map();
  const rows = [];
  for (const source of data.downloads) {
    if (source.project) {
      sources.set(source.project, source);
    } else if (["QUEUED", "RUNNING"].includes(source.import_state)) {
      rows.push({
        name: source.title,
        channel: source.channel,
        channel_name: source.channel_name,
        state: source.import_state,
        kind: "AUTO_IMPORT",
        task_id: source.import_job,
        progress: data.jobs.find((j) => j.id === source.import_job)?.progress,
      });
    }
  }
  for (const clip of getProject ? data.rendered : []) {
    if (!files.has(clip.project)) files.set(clip.project, []);
    files.get(clip.project).push(clip);
  }
  for (const p of data.projects) {
    const source = sources.get(p.id);
    if (!p.video || source?.state === "CLEANED" || source?.state === "MISSING")
      continue;
    if (!getProject && !["RUNNING", "QUEUED"].includes(p.state)) continue;
    const outputs = (files.get(p.id) || []).filter(
      (c) => c.revision === p.revision,
    );
    const finished = await finishedCount(p, outputs, getProject);
    // A partial manual plan is visible, but its remaining clips are not jobs.
    if (p.state === "COMPLETED" && (!p.clips || finished >= p.clips)) continue;
    const renders = data.jobs.filter(
      (j) =>
        j.pid === p.id &&
        j.kind === "RENDER" &&
        ["QUEUED", "RUNNING"].includes(j.state),
    );
    const pending = renders
      .filter((j) => j.state === "QUEUED")
      .map((j) => j.id)
      .sort((a, b) => a - b);
    const task =
      p.kind === "RENDER" && p.state === "QUEUED" && pending.length
        ? Math.min(p.task_id, ...pending)
        : p.task_id;
    rows.push({
      ...p,
      channel: source?.channel,
      channel_name: source?.channel_name,
      task_id: task,
      finished,
      pending,
      runningRenders: renders
        .filter((j) => j.state === "RUNNING")
        .sort((a, b) => a.id - b.id),
    });
  }
  const rank = { RUNNING: 0, QUEUED: 1 };
  return rows.sort(
    (a, b) =>
      (rank[a.state] ?? 2) - (rank[b.state] ?? 2) || a.task_id - b.task_id,
  );
}
