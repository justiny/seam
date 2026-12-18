// Reading the local server, and the few formatters every screen shares.

/**
 * What every API response carries, around its data.
 * @template T
 * @typedef {object} Envelope
 * @property {Record<string, number>} contractRevision
 * @property {{ run: string, build: string, time: string } | null} latestScan
 * @property {{ checked: string[], notChecked: { scenario: string, reason: string }[] } | null} coverage
 * @property {T} data
 */

/**
 * A hosted copy of Seam has no server. Its pages carry a meta tag naming the folder that holds
 * each endpoint's saved answer, and nothing in it can be changed. Null when a server answers.
 */
const snapshot =
  document.querySelector('meta[name="seam-snapshot"]')?.getAttribute("content") ?? null;

/** True in a hosted copy: there is no server to save, sign or publish through. */
export const readOnly = snapshot !== null;

/** What a hosted copy says wherever the local app would save, sign or publish. */
export const READ_ONLY =
  "This is a read-only copy of Seam. Run Seam on your own machine to save, sign or publish.";

/**
 * Where an API path is read from: the server, or its saved answer in a hosted copy.
 * @param {string} path
 */
export const dataUrl = (path) => (snapshot === null ? path : `${snapshot}${path}.json`);

/**
 * Where a file beside the data is read from, such as a scan's screenshot.
 * @param {string} path
 */
export const fileUrl = (path) => (snapshot === null ? path : `${snapshot}${path}`);

/**
 * Reads one endpoint. A refusal or a failure is thrown with the server's own message.
 * @template T
 * @param {string} path
 * @returns {Promise<Envelope<T>>}
 */
export async function getData(path) {
  const response = await fetch(dataUrl(path));
  /** @type {Envelope<T> & { error?: { message: string } }} */
  const body = await response.json();
  // A hosted copy saves a refusal as it saves any answer, so the body says it is one.
  if (!response.ok || body.error) {
    throw new Error(body.error?.message ?? `${path} answered ${response.status}`);
  }
  return body;
}

/** @param {string} build */
export const shortBuild = (build) => build.slice(0, 7);

/**
 * The time a run started. A run id begins with its UTC time, punctuation removed.
 * @param {string} run
 */
export function runTime(run) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z/.exec(run);
  return m === null ? null : new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.${m[7]}Z`);
}

/** @param {Date} date */
export const dayLabel = (date) =>
  date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

/** @param {Date} date */
export const timeLabel = (date) =>
  date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** @param {Date} date */
export const dateTimeLabel = (date) =>
  `${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${timeLabel(date)}`;

/**
 * "1 scenario", "2 scenarios".
 * @param {number} count
 * @param {string} one
 * @param {string} [many]
 */
export const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/**
 * Sends one JSON value. A refusal is returned, not thrown, so a form can show each reason.
 * @template T
 * @param {string} path
 * @param {unknown} value
 * @returns {Promise<{ ok: boolean, body: Envelope<T> & { error?: { code?: string, message: string, errors?: { code: string, pointer: string, message: string }[] } } }>}
 */
export async function postData(path, value) {
  if (readOnly) {
    // Nothing is sent. The refusal has the shape of a server's, so each form shows it.
    const body = /** @type {Envelope<T> & { error: { code: string, message: string } }} */ ({
      error: { code: "read-only", message: READ_ONLY },
    });
    return { ok: false, body };
  }
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(value),
  });
  return { ok: response.ok, body: await response.json() };
}
