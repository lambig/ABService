# SPDX-License-Identifier: GPL-3.0-or-later
"""Bounded local PCM -> fixed HCQT -> fixed Deep Salience CNN worker."""
import argparse
import ctypes
import json
import os
import platform
from pathlib import Path
import struct
import sys
import time

os.environ['TF_CPP_MIN_LOG_LEVEL'] = '2'
os.environ['TF_ENABLE_ONEDNN_OPTS'] = '0'
os.environ['CUDA_VISIBLE_DEVICES'] = '-1'
import numpy as np
import tensorflow as tf
import keras

p = argparse.ArgumentParser()
p.add_argument('--library', required=True)
p.add_argument('--weights', required=True)
p.add_argument('--threads', type=int, default=12)
p.add_argument('--tile', type=int, default=256)
a = p.parse_args()
if not 1 <= a.threads <= 12 or a.tile != 256:
    raise ValueError('Unsupported CPU/tile configuration')
if (tf.__version__, keras.__version__, np.__version__) != ('2.20.0', '3.15.1', '2.5.4'):
    raise ValueError('Use the pinned requirements.txt runtime')
tf.config.threading.set_intra_op_parallelism_threads(a.threads)
tf.config.threading.set_inter_op_parallelism_threads(1)
layers = keras.layers
inp = layers.Input(shape=(360, None, 6))
x = layers.BatchNormalization()(inp)
for count, shape in [(128, (5, 5)), (64, (5, 5)), (64, (3, 3)), (64, (3, 3)), (8, (70, 3))]:
    x = layers.Conv2D(count, shape, padding='same', activation='relu')(x)
    x = layers.BatchNormalization()(x)
x = layers.Conv2D(1, (1, 1), padding='same', activation='sigmoid')(x)
model = keras.Model(inp, x)
flat = np.fromfile(a.weights, dtype='<f4')
position = 0
for weight in model.weights:
    size = int(np.prod(weight.shape))
    weight.assign(flat[position:position+size].reshape(weight.shape))
    position += size
if position != len(flat) or not np.isfinite(flat).all():
    raise ValueError('Fixed architecture/weights mismatch')
e = ctypes.CDLL(str(Path(a.library).resolve()))
e.initialize.argtypes = [ctypes.c_size_t]
e.initialize.restype = ctypes.c_void_p
e.infer.argtypes = []
e.infer.restype = ctypes.c_void_p
e.dispose.argtypes = []
e.dispose.restype = None

def respond(value, data=b''):
    encoded = json.dumps(value).encode('utf8')
    sys.stdout.buffer.write(struct.pack('<I', len(encoded))+encoded+data)
    sys.stdout.buffer.flush()

def read_exact(count):
    chunks = []
    while count:
        part = sys.stdin.buffer.read(count)
        if not part:
            if chunks:
                raise EOFError('Truncated request')
            return None
        chunks.append(part)
        count -= len(part)
    return b''.join(chunks)

def peak_memory():
    if os.name != 'nt':
        return None
    class MemoryCounters(ctypes.Structure):
        _fields_ = [('cb', ctypes.c_uint32), ('PageFaultCount', ctypes.c_uint32)] + [(name, ctypes.c_size_t) for name in ['PeakWorkingSetSize', 'WorkingSetSize', 'QuotaPeakPagedPoolUsage', 'QuotaPagedPoolUsage', 'QuotaPeakNonPagedPoolUsage', 'QuotaNonPagedPoolUsage', 'PagefileUsage', 'PeakPagefileUsage']]
    counters = MemoryCounters()
    counters.cb = ctypes.sizeof(counters)
    get_current = ctypes.windll.kernel32.GetCurrentProcess
    get_current.restype = ctypes.c_void_p
    get_info = ctypes.windll.psapi.GetProcessMemoryInfo
    get_info.argtypes = [ctypes.c_void_p, ctypes.POINTER(MemoryCounters), ctypes.c_uint32]
    if not get_info(get_current(), ctypes.byref(counters), counters.cb):
        raise ctypes.WinError()
    return counters.PeakWorkingSetSize

respond({'ready': True, 'runtime': {'python': platform.python_version(), 'tensorflow': tf.__version__, 'keras': keras.__version__, 'numpy': np.__version__}, 'threads': a.threads, 'tile': a.tile})
while True:
    header = read_exact(12)
    if header is None:
        break
    samples, start, stop = struct.unpack('<III', header)
    frames = samples//256+1
    if not (0 < samples <= 22050*60 and 0 <= start < stop <= frames):
        raise ValueError('Invalid bounded window')
    payload = read_exact(samples*4)
    if payload is None:
        raise EOFError('Missing PCM')
    pcm = np.frombuffer(payload, dtype='<f4')
    if not np.isfinite(pcm).all():
        raise ValueError('Nonfinite PCM')
    began = time.perf_counter()
    pointer = e.initialize(samples)
    if not pointer:
        raise ValueError('HCQT initialization failed')
    try:
        ctypes.memmove(pointer, pcm.ctypes.data, pcm.nbytes)
        out = e.infer()
        if not out:
            raise ValueError('HCQT failed')
        feature = np.ctypeslib.as_array(ctypes.cast(out, ctypes.POINTER(ctypes.c_float)), shape=(360*frames*6,)).copy().reshape(1,360,frames,6)
    finally:
        e.dispose()
    hcqt_ms = (time.perf_counter()-began)*1000
    began = time.perf_counter()
    result = np.empty((360,stop-start), dtype='<f4')
    for first in range(start, stop, a.tile):
        end = min(stop, first+a.tile)
        left, right = max(0,first-7), min(frames,end+7)
        value = model(feature[:,:,left:right,:], training=False).numpy()[0,:,:,0]
        result[:,first-start:end-start] = value[:,first-left:end-left]
    cnn_ms = (time.perf_counter()-began)*1000
    if not np.isfinite(result).all() or np.any(result<0) or np.any(result>1):
        raise ValueError('Invalid salience')
    respond({'frames': stop-start, 'bytes': result.nbytes, 'hcqtMs': hcqt_ms, 'cnnMs': cnn_ms,
             'cpuSeconds': time.process_time(), 'peakWorkingSetBytes': peak_memory()}, result.tobytes())
