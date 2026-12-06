import importlib.util
import json
from pathlib import Path
import shlex
import tempfile
from types import SimpleNamespace
import unittest

ROOT = Path(__file__).resolve().parents[1]
def module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value
installer = module('installer', ROOT / 'host/cohost/install_release.py')
transport = module('observer', Path(__file__).with_name('hotfix-runtime.py'))

class Runtime(unittest.TestCase):
    def fixture(self, state):
        (state / 'deploy.lock').touch()
        current = {'source': 'a' * 40, 'name': 'fixture', 'image': 'fixture.example/image@sha256:' + 'b' * 64,
                   'compose': {'secret': 'must-not-escape'}}
        (state / 'current.json').write_text(json.dumps(current))
        return current

    def test_actual_container_identity_and_state_not_only_recorded_sha(self):
        with tempfile.TemporaryDirectory() as directory:
            state = Path(directory)
            current = self.fixture(state)
            image_id = 'sha256:' + 'c' * 64
            expected = {'base': current['source'], 'target': current['name']}
            def execute(args, **kwargs):
                if args[1] == 'ps': value = 'd' * 12
                elif args[1] == 'inspect':
                    self.assertEqual(args[-1], '[{{json .Image}},{{json .Config.Image}},{{json .State.Running}}]')
                    value = json.dumps([image_id, current['image'], True])
                else: value = image_id
                return SimpleNamespace(returncode=0, stdout=value.encode())
            installer.check_runtime(state, expected, execute)
            for change in [{'base': 'e' * 40}, {'target': 'other'}, {'base': 'main'}]:
                with self.assertRaises(ValueError):
                    installer.check_runtime(state, {**expected, **change}, lambda *a, **k: self.fail('No Docker call allowed'))
            for actual in [[image_id, current['image'], False], ['sha256:' + 'e' * 64, current['image'], True],
                           [image_id, 'other.example/image@sha256:' + 'b' * 64, True]]:
                def changed(args, **kwargs):
                    return SimpleNamespace(returncode=0, stdout=json.dumps(actual).encode()) if args[1] == 'inspect' else execute(args, **kwargs)
                with self.assertRaises(ValueError): installer.check_runtime(state, expected, changed)
            for ids in ['', 'd' * 12 + '\n' + 'e' * 12]:
                with self.assertRaises(ValueError):
                    installer.check_runtime(state, expected, lambda *a, **k: SimpleNamespace(returncode=0, stdout=ids.encode()))

    def test_remote_payload_is_read_only_and_has_a_bounded_timeout(self):
        params = transport.parameters('a' * 40, 'fixture')
        self.assertEqual(params['executionTimeout'], ['200'])
        args = shlex.split(params['commands'][0])
        self.assertEqual(args[:3], ['timeout', '--kill-after=5s', '180s'])
        script = args[args.index('-c') + 1]
        compile(script, '<remote>', 'exec')
        self.assertIn("'__name__':'runtime_check'", script)
        self.assertIn("ns['check_runtime']", script)
        self.assertNotIn("ns['install']", script)
        for base, target in [('main', 'fixture'), ('a' * 40, "$(echo bad)")]:
            with self.assertRaises(ValueError): transport.parameters(base, target)

if __name__ == '__main__': unittest.main()
