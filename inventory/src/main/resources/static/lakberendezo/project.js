import {point, rectangle} from './geometry.js';

export function newProject(id, name, sample = false) {
    const project = {
        id, name, nodes: [], walls: [], openings: [],
        variants: [{id: 'n1', name: 'N1', furniture: []}],
    };
    if (!sample) return project;
    project.nodes = [
        {id: 'a', ...point(0, 0)}, {id: 'b', ...point(5500, 0)},
        {id: 'c', ...point(5500, 3900)}, {id: 'd', ...point(0, 3900)},
    ];
    project.walls = ['ab', 'bc', 'cd', 'da'].map(pair => ({
        id: pair, start: pair[0], end: pair[1], thickness: 200,
    }));
    project.openings = [
        {id: 'door', wallId: 'cd', type: 'door', offset: 800, width: 900, swing: 1},
        {id: 'window', wallId: 'ab', type: 'window', offset: 1850, width: 1800},
    ];
    project.variants[0].furniture = [
        {id: 'sofa', name: 'Sarokkanapé', x: 850, y: 850, rotation: 0,
            points: [point(0, 0), point(2450, 0), point(2450, 900),
                point(900, 900), point(900, 1750), point(0, 1750)]},
        {id: 'table', name: 'Dohányzóasztal', x: 1900, y: 2500, rotation: 0, points: rectangle(1020, 550)},
        {id: 'stand', name: 'TV-állvány', x: 4650, y: 1050, rotation: 0, points: rectangle(450, 1800)},
    ];
    project.variants.push({
        id: 'n2', name: 'N2',
        furniture: structuredClone(project.variants[0].furniture),
    });
    project.variants[1].furniture[1].x = 2200;
    return project;
}

export function wallEnds(project, wall) {
    return [project.nodes.find(n => n.id === wall.start), project.nodes.find(n => n.id === wall.end)];
}
