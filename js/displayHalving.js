var halvingTimer = null;
var halvingHasData = false;
var halvingRemainingBlocks = null;
var halvingEstimatedSeconds = 0;
var halvingLastFetchedAt = null;

var HalvingApi = (typeof window !== 'undefined' ? window.Halving : globalThis.Halving) || globalThis.Halving;

function setText(id, value) {
    $('#' + id).text(value);
}

function resetProgress() {
    $('#halving-progress').attr('aria-valuenow', '0').attr('aria-valuetext', 'No chain data');
    $('#halving-progress-bar').css('width', '0%');
}

function renderHalvingError(message) {
    halvingHasData = false;
    halvingRemainingBlocks = null;
    halvingEstimatedSeconds = 0;
    halvingLastFetchedAt = null;

    setText('halving-status', message || 'Chain data unavailable');
    setText('halving-remaining', '–');
    setText('halving-current', '–');
    setText('halving-target', '–');
    setText('halving-percent', '–');
    setText('halving-time', '–');
    resetProgress();
}

function renderHalvingHeight(height) {
    var state;
    try {
        state = HalvingApi.getHalvingState(HalvingApi.validateHeight(height));
    } catch (error) {
        renderHalvingError('Invalid chain height.');
        return;
    }

    var progressPercent = state.progress * 100;
    halvingHasData = true;
    halvingRemainingBlocks = state.remainingBlocks;
    halvingEstimatedSeconds = state.estimatedSecondsRemaining;
    halvingLastFetchedAt = Date.now();

    setText('halving-current', fmtNum(state.height));
    setText('halving-target', fmtNum(state.targetHeight));
    setText('halving-remaining', fmtNum(state.remainingBlocks));
    setText('halving-percent', progressPercent.toFixed(2) + '%');
    setText('halving-status', state.remainingBlocks === 0 ? 'Halving block reached' : 'Live chain data · approximate time');

    $('#halving-progress').attr('aria-valuenow', String(progressPercent)).attr('aria-valuetext', progressPercent.toFixed(2) + '%');
    $('#halving-progress-bar').css('width', progressPercent + '%');

    renderTick();
}

function renderTick() {
    if (!$('#halving-card').length || !halvingHasData) return;

    if (halvingRemainingBlocks === 0) {
        setText('halving-time', 'Halving block reached');
        return;
    }

    var elapsedSeconds = halvingLastFetchedAt === null ? 0 : Math.max(0, (Date.now() - halvingLastFetchedAt) / 1000);
    var left = Math.max(0, halvingEstimatedSeconds - elapsedSeconds);

    if (left === 0) {
        setText('halving-time', 'Waiting for halving block…');
        return;
    }

    setText('halving-time', HalvingApi.formatDuration(Math.ceil(left)));
}

if (halvingTimer === null && typeof window !== 'undefined') halvingTimer = setInterval(renderTick, 1000);

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { renderHalvingHeight, renderHalvingError, renderTick };
}
