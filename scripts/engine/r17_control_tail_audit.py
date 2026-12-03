"""Independent event/approval reconciliation for the frozen inline MCP profile.

This runs after collection and adds no work to the measurement actor.
"""
import math


def reconcile_events(samples, replies, preset, repetition):
    cursor = 0
    wire_cursor = 0
    last_end = 0
    seen_changes = set()
    seen_grants = set()

    def take(kind, labels, name=None):
        nonlocal cursor, wire_cursor, last_end
        assert cursor < len(samples), 'Missing timing event'
        event = samples[cursor]
        cursor += 1
        assert event['kind'] == kind, (cursor, kind, event['kind'])
        assert event['status'] == 'PASS'
        assert math.isfinite(event['ms']) and event['ms'] >= 0
        for key, value in labels.items():
            assert event[key] == value, (cursor, key)
        if kind != 'request':
            return event
        assert event['name'] == name
        assert math.isfinite(event['start']) and math.isfinite(event['end'])
        assert last_end <= event['start'] <= event['end'], 'Nonserial request timeline'
        last_end = event['end']
        reply = replies[wire_cursor]
        wire_cursor += 1
        assert reply['jsonrpc'] == '2.0' and reply['id'] == wire_cursor, 'Wire identity mismatch'
        assert not reply.get('error') and not reply['result'].get('isError')
        return event, reply['result']['structuredContent']

    def files(value):
        rows = [(f['path'], f['beforeHash'], f['afterHash']) for f in value['files']]
        assert rows and len({r[0] for r in rows}) == len(rows)
        return sorted(rows)

    def apply_sequence(labels, original=None):
        restoring = original is not None
        request, proposal = take('request', labels, 'change.propose_rollback' if restoring else 'change.propose')
        assert proposal['status'] == 'awaitingApproval' and proposal['approval'] is None
        assert proposal['id'] not in seen_changes, 'Reused change identity'
        seen_changes.add(proposal['id'])
        if not restoring:
            assert take('proposal', labels)['ms'] >= request['ms']
        read_request, review = take('request', labels, 'change.read')
        assert take('review', labels)['ms'] >= read_request['ms']
        assert review['id'] == proposal['id'] and review['proposalHash'] == proposal['proposalHash']
        assert review['status'] == 'awaitingApproval' and review['approval'] is None
        assert files(review) == files(proposal), 'Review/proposal file mismatch'
        assert len(review['operations']) == 1
        if restoring:
            operation = review['operations'][0]
            assert operation['command'] == 'change.rollback'
            assert operation['input'] == {'id': original['id'], 'expectedProposalHash': original['proposalHash']}, 'Inverse addresses wrong original'
            assert files(review) == sorted((path, after, before) for path, before, after in files(original)), 'Inverse files differ'
        else:
            assert review['operations'][0]['command'] == labels['command']
        apply_request, applied = take('request', labels, 'change.apply')
        if not restoring:
            assert take('apply', labels)['ms'] >= apply_request['ms']
        whole = take('restore' if restoring else 'forward', labels)
        assert whole['ms'] >= apply_request['end'] - request['start'], 'End-to-end timing omits work'
        assert applied['status'] == 'applied'
        assert (applied['id'], applied['proposalHash']) == (proposal['id'], proposal['proposalHash'])
        assert files(applied) == files(review), 'Applied bytes were not the reviewed bytes'
        authority = applied['approval']['authority']
        assert authority['kind'] == 'codex' and authority['proposalHash'] == proposal['proposalHash']
        grant = authority['grantId']
        assert isinstance(grant, str) and grant and grant not in seen_grants, 'Reused approval grant'
        seen_grants.add(grant)
        return applied

    cold = dict(preset=preset, phase='cold', slot=0)
    cold_request, _ = take('request', cold, 'project.read_file')
    assert take('cold-launch-first-result', cold)['ms'] >= cold_request['ms']
    commands = ['prefab.create'] + ['scene.component.update'] * 7
    if preset != '2d':
        commands[3] = 'project.file.write'
    for phase, batches in [('warm', [8]), ('measured', [24, 24, 24, 24, 4])]:
        ordinal = 0
        for batch, count in enumerate(batches, 1):
            applied = []
            for offset in range(count):
                ordinal += 1
                slot = offset % 8 + 1
                labels = dict(preset=preset, repetition=repetition, phase=phase,
                              batch=batch, cycle=offset // 8 + 1, slot=slot, ordinal=ordinal)
                labels['command'] = commands[slot - 1]
                query, value = take('request', labels, 'project.read_file')
                assert value['path'] == 'scenes/main.game.json'
                assert take('query', labels)['ms'] >= query['ms']
                applied.append(apply_sequence(labels))
            labels = dict(preset=preset, repetition=repetition, phase=phase,
                          batch=batch, slot=0, command='change.propose_rollback')
            for original in reversed(applied):
                apply_sequence(labels, original)
    assert cursor == len(samples) and wire_cursor == len(replies), 'Unexpected extra events'
    assert len(seen_changes) == len(seen_grants) == 216
    return dict(status='PASS',serialRequests=wire_cursor,uniqueChanges=216,
                uniqueApprovalGrants=216,reviewedApplyChains=216,addressedInverses=108,
                exactBatchAndTimingOrder=True)
