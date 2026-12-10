import {length, openingFits} from './geometry.js';
import {wallEnds} from './project.js';

const route = 'lakberendezo/projects';
const headers = {'Content-Type': 'application/json'};
export const newId = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
};

function snapshot(project) {
    const {name, nodes, walls, openings, variants} = project;
    const byId = new Map(walls.map(wall => [wall.id, wall]));
    const marked = openings.map(({overhang, ...opening}) => {
        const fits = openingFits(opening, length(...wallEnds(project, byId.get(opening.wallId))));
        return fits ? opening : {...opening, overhang: true};
    });
    return structuredClone({name, plan: {version: 1, nodes, walls, openings: marked, variants}});
}

export function projectFromServer({id, name, plan}) {
    const {nodes, walls, openings, variants} = plan;
    return {id, name, nodes, walls, openings: openings.map(({overhang, ...opening}) => opening), variants};
}

export function autosaver(auth, owner, changed) {
    const projects = new Map();
    const ownerHeader = {'X-Otthontar-User': owner};
    let connected = false;

    function state(id) {
        if (!projects.has(id)) projects.set(id, {serverId: null, revision: null, pending: null, request: null, running: false,
            error: null, conflict: false});
        return projects.get(id);
    }
    function status(id) {
        const s = state(id);
        if (s.conflict) return {text: 'Ütközés. A helyi terv megmaradt. Letöltheted, vagy megnyithatod a szerververziót.', conflict: true};
        if (s.error) return {text: `A terv ezen a lapon megmaradt. ${s.error}`, retry: true};
        if (s.running || s.pending || s.request) return {text: 'Mentés…'};
        if (s.revision !== null) return {text: 'A szerverre mentve.'};
        return {text: 'A szerkesztett projekt automatikusan mentődik.'};
    }
    async function drain(id) {
        const s = state(id);
        if (!connected || s.running || s.conflict || s.error || (!s.request && !s.pending)) return;
        if (!s.request) {
            const first = s.revision === null;
            s.request = {first, body: JSON.stringify({...s.pending, requestId: newId(),
                ...(first ? {creationId: id} : {expectedRevision: s.revision})})};
            s.pending = null;
        }
        s.running = true;
        changed(id);
        try {
            const {first, body} = s.request;
            const result = await auth.api(first ? route : `${route}/${s.serverId}`,
                {method: first ? 'POST' : 'PUT', headers: {...headers, ...ownerHeader}, body});
            if (typeof result?.id !== 'string' || (!first && result.id !== s.serverId) ||
                !Number.isSafeInteger(result.revision) || result.revision !== (s.revision ?? 0) + 1) {
                throw new Error('A mentés nyugtája nem olvasható. Próbáld újra.');
            }
            s.serverId = result.id;
            s.revision = result.revision;
            s.request = null;
        } catch (error) {
            s.conflict = error.status === 409 && error.applicationProblem === true;
            if (!s.conflict) {
                // A definite validation rejection may be corrected by the next edit. An unknown
                // outcome keeps the original request intact until we receive its receipt.
                if (error.status === 422 || error.status === 413) {
                    const {name, plan} = JSON.parse(s.request.body);
                    s.pending ??= {name, plan};
                    s.request = null;
                }
                s.error = error.message;
            }
        } finally {
            s.running = false;
            changed(id);
            void drain(id);
        }
    }
    return {
        async connect() {
            if (connected) return;
            const account = await auth.init();
            if (account.id !== owner) throw new Error('Jelentkezz be az eredeti fiókkal.');
            connected = true;
            for (const id of projects.keys()) void drain(id);
        },
        list: () => auth.api(route, {headers: ownerHeader}),
        async load(id) {
            const target = state(id).serverId ?? id;
            const result = await auth.api(`${route}/${target}`, {headers: ownerHeader});
            projects.set(id, {serverId: result.id, revision: result.revision, pending: null, request: null, running: false, error: null, conflict: false});
            return projectFromServer({...result, id});
        },
        queue(project) {
            const s = state(project.id);
            s.pending = snapshot(project);
            if (!s.request && !s.conflict) s.error = null;
            void drain(project.id);
            changed(project.id);
        },
        retry(id) {
            const s = state(id);
            s.error = null;
            void drain(id);
        },
        status,
        hasUnsaved: () => [...projects.values()].some(s => s.pending || s.request),
    };
}
