import json
import os
import threading

import pytest

from extras.voice.ledger import Ledger, Refused, worst_case_micro


def spent(path):
    return json.loads(path.read_text(encoding="utf-8"))["spent_micro"]


def test_cost_is_whole_micro_dollars_with_a_ten_second_floor():
    assert worst_case_micro(60) == 3000   # 60 s at $0.00005 per second
    assert worst_case_micro(1.0) == 500   # floor: 10 s is assumed billed
    assert worst_case_micro(10.2) == 550  # a part-second rounds up to the next whole second
    assert all(type(worst_case_micro(s)) is int for s in (0.5, 10, 59.99))


def test_books_before_returning_and_persists_to_the_file(tmp_path):
    path = tmp_path / "ledger.json"
    Ledger(path, 10_000).book(3000)
    assert spent(path) == 3000


def test_refuses_what_would_cross_the_limit_but_allows_landing_exactly_on_it(tmp_path):
    path = tmp_path / "ledger.json"
    ledger = Ledger(path, 5000)
    ledger.book(3000)
    with pytest.raises(Refused) as caught:
        ledger.book(2001)
    assert caught.value.reason == "limit"
    assert spent(path) == 3000  # a refused booking records nothing
    ledger.book(2000)
    assert spent(path) == 5000
    with pytest.raises(Refused):
        ledger.book(1)


def test_a_new_instance_continues_from_the_file(tmp_path):
    path = tmp_path / "ledger.json"
    Ledger(path, 5000).book(4000)
    with pytest.raises(Refused):
        Ledger(path, 5000).book(1500)


@pytest.mark.parametrize("amount", [0, -5, 1.5, "7", True, None])
def test_rejects_a_nonsense_booking_amount(tmp_path, amount):
    path = tmp_path / "ledger.json"
    with pytest.raises(ValueError):
        Ledger(path, 5000).book(amount)
    assert not path.exists()


@pytest.mark.parametrize(
    "content",
    [
        "{not json", "", "[]", "null", '{"v": 1}',
        '{"v": 1, "spent_micro": -1, "off": false}',
        '{"v": 1, "spent_micro": "5", "off": false}',
        '{"v": 1, "spent_micro": 1.5, "off": false}',
        '{"v": 1, "spent_micro": true, "off": false}',
        '{"v": 2, "spent_micro": 0, "off": false}',
        '{"v": true, "spent_micro": 0, "off": false}',
        '{"v": 1, "spent_micro": 0, "off": "no"}',
        '{"v": 1, "spent_micro": 0, "off": false, "extra": 1}',
    ],
)
def test_a_corrupt_file_refuses_and_is_left_untouched(tmp_path, content):
    path = tmp_path / "ledger.json"
    path.write_text(content, encoding="utf-8")
    ledger = Ledger(path, 5000)
    with pytest.raises(Refused) as caught:
        ledger.book(500)
    assert caught.value.reason == "unreadable"
    assert ledger.can_book(500) is False
    assert path.read_text(encoding="utf-8") == content


def test_binary_garbage_refuses(tmp_path):
    path = tmp_path / "ledger.json"
    path.write_bytes(b"\xff\xfe\x00\x80")
    with pytest.raises(Refused):
        Ledger(path, 5000).book(500)


def test_a_missing_file_in_a_writable_directory_starts_at_zero(tmp_path):
    path = tmp_path / "ledger.json"
    ledger = Ledger(path, 5000)
    assert ledger.can_book(500) is True
    assert not path.exists()  # asking creates nothing
    ledger.book(500)
    assert spent(path) == 500


def test_a_missing_file_in_an_unwritable_place_refuses(tmp_path):
    ledger = Ledger(tmp_path / "no-such-dir" / "ledger.json", 5000)
    with pytest.raises(Refused) as caught:
        ledger.book(500)
    assert caught.value.reason == "unwritable"


def test_a_path_that_cannot_be_read_refuses(tmp_path):
    folder = tmp_path / "ledger.json"
    folder.mkdir()  # a directory where the file should be
    with pytest.raises(Refused) as caught:
        Ledger(folder, 5000).book(500)
    assert caught.value.reason == "unreadable"


def test_a_failed_write_refuses_records_nothing_and_leaves_no_temp_file(tmp_path, monkeypatch):
    path = tmp_path / "ledger.json"
    ledger = Ledger(path, 5000)
    ledger.book(500)

    def locked(src, dst):
        raise PermissionError("held open by another process")

    monkeypatch.setattr(os, "replace", locked)
    with pytest.raises(Refused) as caught:
        ledger.book(500)
    assert caught.value.reason == "unwritable"
    monkeypatch.undo()
    assert spent(path) == 500
    assert [p.name for p in tmp_path.iterdir()] == ["ledger.json"]


def test_switch_off_persists_across_instances_and_refuses_everything(tmp_path):
    path = tmp_path / "ledger.json"
    ledger = Ledger(path, 5000)
    ledger.book(500)
    ledger.switch_off()
    for instance in (ledger, Ledger(path, 5000)):
        with pytest.raises(Refused) as caught:
            instance.book(500)
        assert caught.value.reason == "off"
        assert instance.can_book(500) is False
    assert spent(path) == 500


def test_switch_off_holds_in_memory_when_the_file_cannot_be_written(tmp_path):
    ledger = Ledger(tmp_path / "no-such-dir" / "ledger.json", 5000)
    ledger.switch_off()  # must not raise
    with pytest.raises(Refused) as caught:
        ledger.book(500)
    assert caught.value.reason == "off"


def test_switch_off_does_not_overwrite_a_corrupt_file(tmp_path):
    path = tmp_path / "ledger.json"
    path.write_text("{not json", encoding="utf-8")
    Ledger(path, 5000).switch_off()
    assert path.read_text(encoding="utf-8") == "{not json"


def test_concurrent_bookings_cannot_overshoot(tmp_path):
    path = tmp_path / "ledger.json"
    ledger = Ledger(path, 5000)  # room for exactly ten bookings of 500
    start = threading.Barrier(40)
    results = []

    def attempt():
        start.wait()
        try:
            ledger.book(500)
            results.append(True)
        except Refused:
            results.append(False)

    threads = [threading.Thread(target=attempt) for _ in range(40)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert results.count(True) == 10
    assert spent(path) == 5000


def test_refusal_message_never_contains_the_path(tmp_path):
    path = tmp_path / "secret-folder-name" / "ledger.json"
    with pytest.raises(Refused) as caught:
        Ledger(path, 5000).book(500)
    assert "secret-folder-name" not in str(caught.value)
