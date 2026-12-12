(function(root) {
    'use strict';

    var HALVING_INTERVAL = 300000;
    var HALVING_MILESTONES = [50000, 25000, 10000, 5000, 1000, 500, 100, 10];
    var TARGET_BLOCK_TIME_SECONDS = 120;
    var DISCORD_ROLE_ID = '1467596681989193790';
    var MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;
    var SECONDS_PER_DAY = 86400;
    var ISO_8601_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;

    function integer(value, name) {
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
            throw new TypeError(name + ' must be a nonnegative safe integer');
        }
        return value;
    }

    function validateHeight(height) {
        integer(height, 'height');
        return height;
    }

    function pad(value) {
        return (value < 10 ? '0' : '') + value;
    }

    function formatDuration(seconds) {
        if (typeof seconds !== 'number' || !Number.isInteger(seconds) || !isFinite(seconds) || seconds < 0) {
            throw new TypeError('seconds must be a nonnegative finite integer');
        }
        if (seconds === 0) return '0s';

        var days = Math.floor(seconds / SECONDS_PER_DAY);
        var hours = Math.floor((seconds % SECONDS_PER_DAY) / 3600);
        var minutes = Math.floor((seconds % 3600) / 60);
        var secs = seconds % 60;

        return days + 'd ' + pad(hours) + ':' + pad(minutes) + ':' + pad(secs);
    }

    function eventKey(targetHeight, milestoneKey) {
        integer(targetHeight, 'targetHeight');
        var validMilestone = milestoneKey === 'halving' ||
            (typeof milestoneKey === 'string' && HALVING_MILESTONES.some(function(milestone) {
                return String(milestone) === milestoneKey;
            }));
        if (!validMilestone) throw new TypeError('invalid milestoneKey');
        return targetHeight + ':' + milestoneKey;
    }

    function getHalvingState(height) {
        validateHeight(height);
        var position = height % HALVING_INTERVAL;
        var remainingBlocks = position === 0 ? 0 : HALVING_INTERVAL - position;
        var estimatedSecondsRemaining = remainingBlocks * TARGET_BLOCK_TIME_SECONDS;
        var targetHeight = height + remainingBlocks;
        if (targetHeight > MAX_SAFE_INTEGER) throw new TypeError('height leaves no safe halving target');

        return {
            height: height,
            interval: HALVING_INTERVAL,
            position: position,
            remainingBlocks: remainingBlocks,
            targetHeight: targetHeight,
            cycle: Math.floor(height / HALVING_INTERVAL),
            progress: position / HALVING_INTERVAL,
            isHalving: position === 0 && height > 0,
            lastCompletedHalvingHeight: Math.floor(height / HALVING_INTERVAL) * HALVING_INTERVAL,
            estimatedSecondsRemaining: estimatedSecondsRemaining,
            estimatedDuration: formatDuration(estimatedSecondsRemaining)
        };
    }

    function getDueAlerts(height, notified) {
        validateHeight(height);
        if (notified === undefined) notified = [];
        if (!Array.isArray(notified)) throw new TypeError('notified must be an array of event keys');
        for (var i = 0; i < notified.length; i++) {
            if (typeof notified[i] !== 'string' || notified[i] === '') throw new TypeError('notified keys must be nonempty strings');
        }

        var sent = new Set(notified);
        var due = [];
        var state = getHalvingState(height);
        var remaining = state.remainingBlocks;
        var targetHeight = state.targetHeight;

        function add(event) {
            event.key = eventKey(event.targetHeight, event.milestoneKey);
            if (!sent.has(event.key)) due.push(event);
        }

        if (remaining > 0) {
            HALVING_MILESTONES.forEach(function(milestone) {
                if (remaining <= milestone) {
                    add({
                        kind: 'approaching',
                        targetHeight: targetHeight,
                        milestoneKey: String(milestone),
                        milestone: milestone,
                        currentHeight: height,
                        blocksRemaining: remaining
                    });
                }
            });
        }

        var lastCompletedHalvingHeight = state.lastCompletedHalvingHeight;
        if (lastCompletedHalvingHeight > 0) {
            add({
                kind: 'halving',
                targetHeight: lastCompletedHalvingHeight,
                milestoneKey: 'halving',
                milestone: null,
                currentHeight: height,
                blocksRemaining: 0
            });
        }

        return due;
    }

    function buildDiscordPayload(event, timestamp) {
        if (!event || typeof event !== 'object' || Array.isArray(event)) throw new TypeError('event required');
        if (event.kind !== 'approaching' && event.kind !== 'halving') throw new TypeError('invalid event kind');

        var currentHeight = integer(event.currentHeight, 'currentHeight');
        var targetHeight = integer(event.targetHeight, 'targetHeight');
        var blocksRemaining = integer(event.blocksRemaining, 'blocksRemaining');
        var isApproaching = event.kind === 'approaching';

        if (targetHeight === 0) throw new TypeError('invalid targetHeight');
        if (targetHeight % HALVING_INTERVAL !== 0) throw new TypeError('invalid halving target');

        if (isApproaching) {
            if (typeof event.milestone !== 'number' ||
                HALVING_MILESTONES.indexOf(event.milestone) === -1 ||
                !Number.isSafeInteger(event.milestone) ||
                event.milestone < 0) throw new TypeError('invalid milestone');
            if (event.milestoneKey !== String(event.milestone)) throw new TypeError('invalid milestoneKey');
            if (blocksRemaining === 0 || blocksRemaining > event.milestone) throw new TypeError('invalid blocksRemaining');
        } else {
            if (event.milestone !== null || event.milestoneKey !== 'halving') throw new TypeError('invalid halving checkpoint');
            if (blocksRemaining !== 0) throw new TypeError('invalid blocksRemaining');
            if (targetHeight > currentHeight) throw new TypeError('halving has not occurred');
        }

        var eventTimestamp = timestamp === undefined ? new Date().toISOString() : timestamp;
        if (typeof eventTimestamp !== 'string' || !eventTimestamp || !ISO_8601_RE.test(eventTimestamp) ||
            !isFinite(new Date(eventTimestamp).getTime())) throw new TypeError('invalid timestamp');

        var checkpoint = isApproaching ? event.milestone + ' blocks remaining' : 'Halving block';
        var nextTargetHeight = targetHeight + HALVING_INTERVAL;
        var estimated = isApproaching
            ? formatDuration(blocksRemaining * TARGET_BLOCK_TIME_SECONDS) + ' (at 120s/block)'
            : formatDuration(HALVING_INTERVAL * TARGET_BLOCK_TIME_SECONDS) + ' (at 120s/block)';
        var description = isApproaching
            ? 'Current block **' + currentHeight + '**. Block **' + targetHeight + '** is **' + blocksRemaining +
                '** blocks away. **' + event.milestone + '**-block checkpoint reached.'
            : 'Block **' + targetHeight + '** is a 300,000-block reward-halving checkpoint. Next halving at **' +
                nextTargetHeight + '**.';

        var fields = [
            { name: 'Current block', value: String(currentHeight), inline: true },
            { name: 'Halving block', value: String(targetHeight), inline: true },
            { name: 'Blocks remaining', value: String(blocksRemaining), inline: true },
            { name: 'Checkpoint', value: checkpoint, inline: true }
        ];
        if (!isApproaching) {
            fields.push(
                { name: 'Next halving block', value: String(nextTargetHeight), inline: true },
                { name: 'Blocks to next halving', value: String(HALVING_INTERVAL), inline: true }
            );
        }
        fields.push(
            { name: 'Estimated time remaining', value: estimated, inline: false }
        );

        return {
            content: '<@&' + DISCORD_ROLE_ID + '>',
            embeds: [{
                title: isApproaching ? 'MWC halving in ' + blocksRemaining + ' blocks' : 'MWC halving block reached',
                description: description,
                color: 0xF5A524,
                fields: fields,
                timestamp: eventTimestamp,
                footer: { text: 'MinersWorldCoin · api.minersworld.org' }
            }],
            allowed_mentions: { parse: [], roles: [DISCORD_ROLE_ID] }
        };
    }

    var api = {
        HALVING_INTERVAL: HALVING_INTERVAL,
        HALVING_MILESTONES: HALVING_MILESTONES,
        TARGET_BLOCK_TIME_SECONDS: TARGET_BLOCK_TIME_SECONDS,
        DISCORD_ROLE_ID: DISCORD_ROLE_ID,
        validateHeight: validateHeight,
        getHalvingState: getHalvingState,
        eventKey: eventKey,
        getDueAlerts: getDueAlerts,
        formatDuration: formatDuration,
        buildDiscordPayload: buildDiscordPayload
    };

    root.Halving = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
