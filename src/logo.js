'use strict';

/**
 * La marque de Shardtown pour un terminal, rangée par rangée. `QUARTS` la
 * dessine en quarts de case, `DEMIS` en demi-cases, pour les polices qui
 * n'ont pas les quarts.
 *
 * Ce fichier n'est pas écrit à la main : il est tiré du logo du site.
 */

const QUARTS = [
    '      ▗▄█      ',
    '     ▗██▙      ',
    '     ████▙▄    ',
    '     ███▀▀███▄ ',
    '   ▗▟███  ▗███▙',
    '▝███████▛▀▀▀▜██',
    '   ▀▀▀       ▐▌',
];

const DEMIS = [
    '       ▄█      ',
    '     ▄███      ',
    '     █████▄    ',
    '     ███▀▀███▄ ',
    '   ▄████  ▄████',
    '▀███████▀▀▀▀███',
    '   ▀▀▀       ▀▀',
];

module.exports = { QUARTS, DEMIS };
