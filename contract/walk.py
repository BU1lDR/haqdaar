"""The two loops every consumer of a CaseResult needs, written once."""


def iter_branches(result):
    """(plan, branch) for every branch of every plan, in result order."""
    for plan in result.plans:
        for branch in plan.branches:
            yield plan, branch


def iter_docs(result):
    """(plan, branch, package, item, doc): the common checklist first (package None), then each package by index."""
    for plan, branch in iter_branches(result):
        for item in branch.checklist:
            for doc in item.docs:
                yield plan, branch, None, item, doc
        for i, package in enumerate(branch.alternatives):
            for item in package:
                for doc in item.docs:
                    yield plan, branch, i, item, doc
