"""Parse build call sites as data; never execute the inspected module."""
import ast
import json
import sys


def inspect(source):
    tree = ast.parse(source)
    findings = []
    builds = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        strings = [item.value for argument in node.args for item in ast.walk(argument)
                   if isinstance(item, ast.Constant) and isinstance(item.value, str)]
        if 'build' not in strings:
            continue
        builds.append(node)
        timeout = next((arg.value for arg in node.keywords if arg.arg == 'timeout'), None)
        if not (isinstance(node.func, ast.Name) and node.func.id == 'run'
                and isinstance(timeout, ast.Constant) and type(timeout.value) in (int, float)
                and 0 < timeout.value <= 1200):
            findings.append({'line': node.lineno, 'message': 'Use run with an explicit build timeout of at most 1200 seconds.'})
    wrappers = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == 'run']
    calls = [node for wrapper in wrappers for node in ast.walk(wrapper)
             if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
             and isinstance(node.func.value, ast.Name) and node.func.value.id == 'subprocess'
             and node.func.attr == 'run']
    for node in calls:
        if not any(arg.arg == 'timeout' and isinstance(arg.value, ast.Name)
                   and arg.value.id == 'timeout' for arg in node.keywords):
            findings.append({'line': node.lineno, 'message': 'Forward the reviewed timeout to subprocess.run.'})
    if not builds or len(calls) != 1:
        findings.append({'line': 1, 'message': 'Build entry or run wrapper changed; update the deadline contract.'})
    return findings


if __name__ == '__main__':
    print(json.dumps(inspect(sys.stdin.read())))
