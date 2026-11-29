"""Reversible sufficient statistics and a bounded checksummed non-pickle codec."""
from dataclasses import dataclass
import hashlib
import struct

import numpy as np

MAGIC = b"ALCAI001"
MAX_DIMENSION = 256


def _observation(observation, dimension):
    z, y = observation
    z = np.asarray(z, dtype=np.float64)
    if z.shape != (dimension,) or not np.isfinite(z).all() or not np.isfinite(y):
        raise ValueError("Invalid numerical observation")
    if abs(float(y)) > 1 or np.max(np.abs(z)) > 2:
        raise ValueError("Observation outside registered numerical bounds")
    return z, float(y)


@dataclass(frozen=True)
class Statistics:
    h: np.ndarray
    g: np.ndarray
    q: float
    n: int

    @classmethod
    def empty(cls, dimension: int = 65):
        if not isinstance(dimension, int) or not 1 <= dimension <= MAX_DIMENSION:
            raise ValueError("Invalid dimension")
        return cls(np.zeros((dimension, dimension)), np.zeros(dimension), 0., 0)

    def validate(self):
        d = self.g.size
        if not 1 <= d <= MAX_DIMENSION or self.g.shape != (d,) or self.h.shape != (d, d):
            raise ValueError("Invalid statistics dimensions")
        if not isinstance(self.n, int) or self.n < 0 or not np.isfinite(self.q):
            raise ValueError("Invalid observation count or squared labels")
        if not np.isfinite(self.h).all() or not np.isfinite(self.g).all():
            raise ValueError("Nonfinite model")
        tolerance = 1e-8 * max(1, self.n)
        if not np.allclose(self.h, self.h.T, atol=tolerance, rtol=1e-10):
            raise ValueError("Asymmetric statistics")
        if self.q < -tolerance or self.q > self.n + tolerance:
            raise ValueError("Invalid squared label sum")
        if self.n == 0 and (np.max(np.abs(self.h)) > tolerance or np.max(np.abs(self.g)) > tolerance or abs(self.q) > tolerance):
            raise ValueError("Empty evidence has nonempty statistics")
        if np.min(np.diag(self.h)) < -tolerance:
            raise ValueError("Invalid negative feature energy")
        return self

    def replace(self, old, new):
        """Return a new state. Remove the EXACT old contribution before adding new."""
        self.validate()
        h, g, q, n = self.h.copy(), self.g.copy(), self.q, self.n
        for observation, sign in ((old, -1), (new, 1)):
            if observation is not None:
                z, y = _observation(observation, g.size)
                h += sign * np.outer(z, z)
                g += sign * z * y
                q += sign * y * y
                n += sign
        return Statistics(h, g, float(q), n).validate()

    def encode(self) -> bytes:
        self.validate()
        d = self.g.size
        numbers = np.concatenate((self.h[np.tril_indices(d)], self.g, [self.q]))
        payload = MAGIC + struct.pack('<IQ', d, self.n) + numbers.astype('<f8').tobytes()
        return payload + hashlib.sha256(payload).digest()

    @classmethod
    def decode(cls, data: bytes):
        if not isinstance(data, bytes) or len(data) < 52 or data[:8] != MAGIC:
            raise ValueError("Invalid model encoding")
        d, n = struct.unpack('<IQ', data[8:20])
        if not 1 <= d <= MAX_DIMENSION or len(data) != 52 + 8 * (d * (d + 1) // 2 + d + 1):
            raise ValueError("Invalid encoded model length")
        if hashlib.sha256(data[:-32]).digest() != data[-32:]:
            raise ValueError("Model checksum mismatch")
        numbers = np.frombuffer(data[20:-32], dtype='<f8').copy()
        triangle = d * (d + 1) // 2
        h = np.zeros((d, d)); h[np.tril_indices(d)] = numbers[:triangle]
        h = h + h.T - np.diag(np.diag(h))
        return cls(h, numbers[triangle:triangle+d], float(numbers[-1]), int(n)).validate()
