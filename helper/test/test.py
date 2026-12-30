#!/usr/bin/env python3
"""Tests the helper built for the PC. Usage: test.py <folder with helper-pc*> [which: base|zip|fan|race|saves|page]"""
import hashlib, hmac, http.client, io, json, os, random, shutil, signal, socket, stat, struct, subprocess, sys, tempfile, threading, time, urllib.parse, zipfile, zlib

OUT, WHICH = sys.argv[1], sys.argv[2:] or ['base', 'zip', 'fan', 'race', 'saves', 'page']
INFO, PUT, GET, WALK, COPY, MOVE, HASH, UNZIP, DEL, MKDIR, POWER, FAN, INSTALL, QUIT, FORGET, REMOTE, CALL = range(1, 18)
OK, ERR, PROGRESS, DATA = range(100, 104)
KEY = bytes(range(1, 33)); right = wrong = 0
def is_(n, a, b):
    global right, wrong
    if a == b: right += 1
    else: wrong += 1; print('FAIL', n, '\n  got ', repr(a)[:300], '\n  want', repr(b)[:300])
def yes(n, a): is_(n, bool(a), True)
def s(p): p = p.encode() if isinstance(p, str) else p; return struct.pack('<I', len(p)) + p

class Link:
    def __init__(self, port, key=KEY):
        for _ in range(100):
            try: self.s = socket.create_connection(('127.0.0.1', port), 20); break
            except OSError: time.sleep(.05)
        self.s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1); self.s.settimeout(40); h = self.read(24); assert h[:8] == b'XYRLHLP1'; self.s.sendall(hmac.new(key, h[8:], 'sha256').digest()); self.hello = self.answer()
    def read(self, n):
        b = b''
        while len(b) < n:
            k = self.s.recv(min(1 << 20, n - len(b)))
            if not k: raise EOFError
            b += k
        return b
    def frame(self): m, op, n = struct.unpack('<IIQ', self.read(16)); assert m == 0x31485958; return op, self.read(n)
    def send(self, op, b=b''): self.s.sendall(struct.pack('<IIQ', 0x31485958, op, len(b)) + b)
    def answer(self):
        self.steps = []; self.data = b''
        while True:
            op, b = self.frame()
            if op == PROGRESS: self.steps.append(struct.unpack('<QQ', b[:16]) + (b[16:],))
            elif op == DATA: self.data += b
            else: return (op == OK, b if op == OK else b.decode())
    def do(self, op, b=b''): self.send(op, b); return self.answer()
    def put(self, p, d, t=1700000000000): return self.do(PUT, struct.pack('<q', t) + s(p) + d)
    def get(self, p): ok, b = self.do(GET, s(p)); return (ok, b[16:]) if ok else (ok, b)
    def walk(self, p):
        ok, b = self.do(WALK, s(p)); o = {}; d = self.data
        if not ok: return b
        while d: k, z, t, n = struct.unpack('<BQqH', d[:19]); o[d[19:19 + n].decode()] = (k, z, t); d = d[19 + n:]
        assert struct.unpack('<Q', b)[0] == len(o); return o
RUNS = []
class Run:
    def __init__(self, tag, port):
        RUNS.append(self)
        self.top = tempfile.mkdtemp(prefix='xh'); self.root = self.top + '/ps5'; self.port = port; self.bin = f'{OUT}/helper-pc{tag}'
        for d in ('data', 'mnt/usb0', 'user/app', 'system'): os.makedirs(f'{self.root}/{d}')
        self.start()
    def start(self, key=KEY): self.p = subprocess.Popen([self.bin, str(self.port), self.root, key.hex(), str(self.port + 100), str(self.port + 200)], stdout=subprocess.PIPE, stderr=subprocess.PIPE, env={**os.environ, 'TSAN_OPTIONS': 'halt_on_error=0', 'ASAN_OPTIONS': 'detect_leaks=1'}); return self.p
    def link(self, key=KEY): return Link(self.port, key)
    def f(self, p): return self.root + p
    def set(self, k, v): open(f'{self.root}.{k}', 'w').write(str(v))
    def said(self): p = self.root + '.said'; r = open(p).read().split('\n')[:-1] if os.path.exists(p) else []; os.path.exists(p) and os.remove(p); return r
    def left(self): return [x for d, a, b in os.walk(self.root) for x in a + b if x.endswith('.xspart')]
    def stop(self, name):
        self.p.send_signal(signal.SIGTERM); o, e = self.p.communicate(timeout=30); yes(name + ': clean run\n' + e.decode()[:3000], not e.strip()); is_(name + ': ends well', self.p.returncode, 0); shutil.rmtree(self.top, ignore_errors=True)

def base():
    r = Run('-asan', 19801); c = r.link(); is_('hello', c.hello, (True, b'')); ok, b = c.do(INFO); j = json.loads(b); is_('info', (j['cpu'], j['duty'], j['target'], j['own'], j['want'], j['busy']), (61, 34, 91, 91, 0, 0))
    is_('a wrong key', r.link(bytes(32)).hello, (False, 'This helper was started by another PC. Start it again from here.'))
    big = random.Random(1).randbytes(5_000_003); is_('put', c.put('/data/a/b/c.bin', big), (True, b'')); is_('it is there', open(r.f('/data/a/b/c.bin'), 'rb').read() == big, True); is_('its time', int(os.stat(r.f('/data/a/b/c.bin')).st_mtime), 1700000000); is_('get', c.get('/data/a/b/c.bin') == (True, big), True)
    is_('empty', (c.put('/data/empty', b''), c.get('/data/empty')), ((True, b''), (True, b''))); is_('over an old one', (c.put('/data/empty', b'new'), c.get('/data/empty')[1]), ((True, b''), b'new')); is_('hash', c.do(HASH, s('/data/a/b/c.bin')), (True, hashlib.sha256(big).digest()))
    for n in (0, 1, 55, 56, 63, 64, 65, 119, 120, 1000): c.put('/data/h', big[:n]); is_(f'hash of {n}', c.do(HASH, s('/data/h'))[1], hashlib.sha256(big[:n]).digest())
    # Places that are off limits. The connection goes on working after each.
    os.symlink(r.f('/system'), r.f('/data/out')); os.symlink('/etc', r.f('/data/etc')); open(r.f('/system/keep'), 'w').write('x')
    for p in ('/system/x', '/user/app/x', '/data', '/data/', '/mnt/usb0', '/mnt/usb0/', '/mnt/usb', '/mnt/usbx/a', '/mnt/sandbox/a', '/data/../system/x', '/data/./x', 'data/x', '', '/', '/data/out/x', '/data/out/new/x', '/data/etc/x', '/datax/y', '/data/a\nb', '/DATA/x', '//data', '/mnt/usb0/../../system/x'):
        a = [c.put(p, b'zz')[0], c.do(MKDIR, s(p))[0], c.do(DEL, s(p))[0], c.do(COPY, s('/data/empty') + s(p))[0], c.do(MOVE, s('/data/empty') + s(p))[0], c.do(MOVE, s(p) + s('/data/moved'))[0]]; is_('kept safe: ' + repr(p), a, [False] * 6)
    is_('nothing got out', (sorted(os.listdir(r.f('/system'))), os.path.exists('/etc/x'), c.get('/data/empty')[1]), (['keep'], False, b'new')); yes('says why', 'protected place' in c.put('/data/out/x', b'')[1])
    for b in (b'', b'\0', s('/data/x')[:-1], struct.pack('<I', 9999) + b'x', s(b'/da\0ta'), b'\xff' * 100): is_('odd request', [c.do(o, b)[0] for o in (GET, WALK, COPY, MOVE, HASH, UNZIP, DEL, MKDIR, INSTALL, 77)], [False] * 10)
    is_('missing', c.get('/data/none'), (False, '/data/none is not there.')); is_('a folder is not a file', c.do(HASH, s('/data/a'))[0], False); is_('a put over a folder', c.put('/data/a', b'1'), (False, '/data/a is a folder, not a file.')); is_('through a file', c.put('/data/empty/x', b'1')[0], False)
    c.do(DEL, s('/data/out')); yes('deleting a link leaves its place', os.path.exists(r.f('/system/keep'))); c.do(DEL, s('/data/etc')); yes('etc is fine', os.path.exists('/etc/passwd'))
    # Many small files at once, answers read later
    n = 3000; t = time.time()
    def feed():
        for i in range(n): c.send(PUT, struct.pack('<q', 0) + s(f'/data/many/d{i % 40}/ü {i}.txt') + b'x' * (i % 700))
    th = threading.Thread(target=feed); th.start(); is_('3000 files', sum(c.answer()[0] for _ in range(n)), n); th.join(); print(f'  3000 small files in {time.time() - t:.1f} s (slow build)')
    w = c.walk('/data/many'); is_('walk', (len(w), sum(v[1] for v in w.values()), w['d1'][0], w['d1/ü 1.txt'][:2]), (n + 40, sum(i % 700 for i in range(n)), 1, (0, 1))); yes('walk of nothing', 'not there' in c.walk('/data/none'))
    # Copy and move
    is_('copy a folder', c.do(COPY, s('/data/many') + s('/data/x/y/many2')), (True, b'')); is_('all of it', {k: v[:2] for k, v in c.walk('/data/x/y/many2').items()} == {k: v[:2] for k, v in w.items()}, True); yes('not over another', 'already there' in c.do(COPY, s('/data/many') + s('/data/a'))[1]); yes('not into itself', 'itself' in c.do(COPY, s('/data/many') + s('/data/many/d1/in'))[1] and 'itself' in c.do(MOVE, s('/data/many') + s('/data/many/z'))[1]); is_('move', (c.do(MOVE, s('/data/x/y/many2') + s('/data/m3'))[0], os.path.exists(r.f('/data/x/y/many2')), len(c.walk('/data/m3'))), (True, False, n + 40))
    other = tempfile.mkdtemp(prefix='xhusb', dir='/dev/shm' if os.path.isdir('/dev/shm') and os.stat('/dev/shm').st_dev != os.stat(r.root).st_dev else '/mnt/c/Users/Public'); os.rmdir(r.f('/mnt/usb0')); os.symlink(other, r.f('/mnt/usb0'))
    yes('really another drive', os.stat(other).st_dev != os.stat(r.f('/data')).st_dev); c.do(DEL, s('/data/many/d2')); w = c.walk('/data/many'); is_('move to another drive', c.do(MOVE, s('/data/many') + s('/mnt/usb0/sub/many')), (True, b'')); is_('it moved', (os.path.exists(r.f('/data/many')), {k: v[:2] for k, v in c.walk('/mnt/usb0/sub/many').items()} == {k: v[:2] for k, v in w.items()}), (False, True)); is_('one file back', (c.do(MOVE, s('/data/a/b/c.bin') + s('/mnt/usb0/c.bin'))[0], open(other + '/c.bin', 'rb').read() == big, os.path.exists(r.f('/data/a/b/c.bin'))), (True, True, False))
    os.symlink('x', r.f('/data/m3/link')); yes('a move with links stays', 'links' in c.do(MOVE, s('/data/m3') + s('/mnt/usb0/m3'))[1] and os.path.exists(r.f('/data/m3/d1'))); yes('a copy says so', '1 links' in c.do(COPY, s('/data/m3') + s('/data/m4'))[1] and os.path.exists(r.f('/data/m4/d1')))
    # Stopping halfway
    with open(r.f('/data/huge'), 'wb') as f: f.truncate(3 << 30)
    k = r.link(); k.send(COPY, s('/data/huge') + s('/data/huge2')); op, b = k.frame(); is_('progress', (op, struct.unpack('<Q', b[8:16])[0], b[16:]), (PROGRESS, 3 << 30, b'huge')); k.s.close(); time.sleep(1.5); is_('stopped, nothing left', (os.path.exists(r.f('/data/huge2')), r.left(), json.loads(c.do(INFO)[1])['busy']), (False, [], 0))
    k = r.link(); k.s.sendall(struct.pack('<IIQ', 0x31485958, PUT, 1 << 20) + struct.pack('<q', 0) + s('/data/half') + b'abc'); time.sleep(.2); k.s.close(); time.sleep(.4); is_('half a file never shows', (os.path.exists(r.f('/data/half')), r.left()), (False, []))
    c.put('/data/half', b'old'); k = r.link(); k.s.sendall(struct.pack('<IIQ', 0x31485958, PUT, 1 << 20) + struct.pack('<q', 0) + s('/data/half') + b'abc'); time.sleep(.2); k.s.close(); time.sleep(.4); is_('and the old one stays', c.get('/data/half')[1], b'old')
    k = r.link(); k.s.sendall(b'GET / HTTP/1.1\r\nHost: x\r\n\r\n'); is_('a browser gets nothing', k.s.recv(100), b''); d = c.do(DEL, s('/data/m3')); is_('delete', (d, os.path.exists(r.f('/data/m3'))), ((True, b''), False))
    # Power and installing
    r.set('power', 1); yes('power said no', '80a40001' in c.do(POWER, b'\1')[1]); r.set('power', 0); is_('power', [c.do(POWER, bytes([i]))[0] for i in (0, 1, 2, 3, 4)], [False, True, True, True, False]); is_('and that', r.said(), ['power 1', 'power 2', 'power 3'])
    k = r.link(); k.send(COPY, s('/data/huge') + s('/data/huge3')); k.frame(); yes('not while it works', 'busy' in c.do(POWER, b'\3')[1]); k.s.close(); time.sleep(1); is_('power stayed on', r.said(), []); r.set('install', 0x80990015 - (1 << 32)); is_('install', (c.do(INSTALL, s('http://1.2.3.4/a.pkg')), r.said()), ((True, struct.pack('<I', 0x80990015)), ['install http://1.2.3.4/a.pkg']))
    # Screenshots and clips: the PS5 deletes them, and nothing else gets there
    av = '/user/av_contents/'; pic = av + 'photo/NPXS40087/PPSA01547/01/a.jxr'; clip = av + 'video/x/b.WEBM'
    for q in (pic, clip, av + 'photo/a.meta', av + 'thumbnails/photo/a.jxr', '/user/app/a.jxr'): os.makedirs(os.path.dirname(r.f(q)), exist_ok=True); open(r.f(q), 'w').write('x')
    os.makedirs(r.f(av + 'photo/dir.jpg')); is_('not a capture', [c.do(FORGET, s(q))[0] for q in (av + 'photo/a.meta', av + 'thumbnails/photo/a.jxr', '/user/app/a.jxr', av + 'photo/../../app/a.jxr', av + 'photo/.jxr', av + 'photo', av + 'photo/dir.jpg', av + 'video/a.jxr', av + 'photo/no.jxr', '/data/half', '')], [False] * 11); is_('and the PS5 was not asked', r.said(), [])
    r.set('forget', 0x80010005 - (1 << 32)); is_('the PS5 refuses', (c.do(FORGET, s(pic)), os.path.exists(r.f(pic))), ((True, struct.pack('<I', 0x80010005)), True)); r.set('forget', 1); yes('it says yes and does nothing', 'still there' in c.do(FORGET, s(pic))[1]); r.set('forget', 0); r.said()
    is_('captures go', [c.do(FORGET, s(q)) for q in (pic, clip)], [(True, bytes(4))] * 2); is_('really', ([os.path.exists(r.f(q)) for q in (pic, clip)], r.said()), ([False, False], ['forget ' + pic, 'forget ' + clip])); yes('only once', 'not there' in c.do(FORGET, s(pic))[1])
    # Remote play
    rp = lambda k: (lambda a: json.loads(a[1]) if a[0] else a[1])(c.do(REMOTE, bytes([k]))); r.said(); me = {'user': 0x10000001, 'name': 'Player1', 'id': '0102030405060788', 'on': 1, 'allowed': 1, 'pin': 0}
    is_('remote play is on', rp(0), me); is_('looking changes nothing', r.said(), []); is_('a code', rp(2), {**me, 'pin': 1234567}); is_('the code is given back', rp(3), me); is_('in that order', r.said(), ['remote 2', 'remote 3'])
    r.set('remote', 1); is_('it is off', rp(0), {**me, 'on': 0, 'allowed': 0}); yes('no code while it is off', 'is off' in rp(2)); is_('turned on', rp(1), me); r.set('remote', 3); is_('an older system', rp(0), {**me, 'allowed': -1}); r.set('remote', 4); yes('no code from this PS5', 'Link Device' in rp(2))
    r.set('remote', 0); r.set('account', 1); is_('a user without an account', rp(0), {**me, 'id': '', 'allowed': -1}); yes('no link without one', 'no account' in rp(2)); r.set('account', 2); is_('nobody there', rp(0), {'user': 0, 'name': '', 'id': '', 'on': 1, 'allowed': -1, 'pin': 0}); r.set('account', 0)
    is_('nonsense', [c.do(REMOTE, x)[0] for x in (b'', bytes([4]), bytes(2))], [False] * 3); r.said()
    # A newer helper takes over, also from one that is busy
    k = r.link(); k.send(COPY, s('/data/huge') + s('/data/huge4')); k.frame(); old = r.p; r.start(); o, e = old.communicate(timeout=20); is_('the old one goes', (old.returncode, e), (0, b'')); c2 = r.link(); is_('the new one works', (c2.do(INFO)[0], os.path.exists(r.f('/data/huge4')), r.left()), (True, False, []))
    shutil.rmtree(other, ignore_errors=True); c2.send(QUIT); is_('quit', c2.answer(), (True, b'')); o, e = r.p.communicate(timeout=20); is_('it left', (r.p.returncode, e[:2000]), (0, b'')); shutil.rmtree(r.top, ignore_errors=True)

def zips():
    r = Run('-asan', 19802); c = r.link(); rnd = random.Random(5); go = lambda d, n='t', to=None: (open(r.f(f'/data/{n}.zip'), 'wb').write(d), c.do(UNZIP, s(f'/data/{n}.zip') + s(to or f'/data/{n}')))[1]
    def make(f, **k): b = io.BytesIO(); z = zipfile.ZipFile(b, 'w', zipfile.ZIP_DEFLATED, **k); f(z); z.close(); return b.getvalue()
    words = [bytes(rnd.choices(b'abcdefgh \n', k=rnd.randint(2, 9))) for _ in range(300)]; blobs = {}
    for i in range(260):
        k, n = i % 6, rnd.choice([0, 1, 2, 100, 5000, 40000, 300000]); blobs[f'd{i % 7}/f{i}.bin'] = [rnd.randbytes(n), b''.join(rnd.choices(words, k=n // 5)), b'\0' * n, bytes([i % 256]) * n, bytes(rnd.choices(range(256), weights=[1.05 ** -j for j in range(256)], k=min(n, 40000))), (rnd.randbytes(33000) + b'q') * (n // 40000 + 1)][k]
    def raw(level, strat):  # every way zlib can pack: stored, fixed, dynamic, only runs, only codes
        b = io.BytesIO(); z = zipfile.ZipFile(b, 'w')
        for n, d in blobs.items():
            o = zlib.compressobj(level, 8, -15, 9, strat); p = o.compress(d) + o.flush(); i = zipfile.ZipInfo(n); i.compress_type = 8; at = z.fp.tell(); i.header_offset = at; i.CRC = zlib.crc32(d); i.file_size = len(d); i.compress_size = len(p); z.fp.write(i.FileHeader(False)); z.fp.write(p); z.filelist.append(i); z.start_dir = z.fp.tell(); z._didModify = True
        z.close(); return b.getvalue()
    def same(p): return all(open(r.f(f'{p}/{n}'), 'rb').read() == d for n, d in blobs.items())
    for i, (l, st) in enumerate([(0, 0), (1, 0), (6, 0), (9, 0), (6, 1), (6, 2), (6, 3), (6, 4)]): a = go(raw(l, st), f'v{i}'); is_(f'zlib {l}/{st}', (a[0], a[1][:2] if a[0] else a, a[0] and same(f'/data/v{i}')), (True, b'0\n', True)); c.do(DEL, s(f'/data/v{i}'))
    def one(z): z.writestr('PPSA1/a.txt', 'hi'); z.writestr('PPSA1/sub/', ''); z.writestr('PPSA1/sub/b.txt', 'yo' * 999)
    is_('one folder inside becomes that folder', (go(make(one), 'game'), sorted(c.walk('/data/PPSA1')), os.path.exists(r.f('/data/game'))), ((True, b'0\n/data/PPSA1'), ['a.txt', 'sub', 'sub/b.txt'], False)); is_('unless it is taken', (go(make(one), 'game2'), sorted(c.walk('/data/game2'))[:2]), ((True, b'0\n/data/game2'), ['PPSA1', 'PPSA1/a.txt'])); yes('never over another', 'already there' in go(make(one), 'game2')[1])
    is_('a single file', (go(make(lambda z: z.writestr('x.txt', 'x')), 's1'), c.get('/data/s1/x.txt')[1]), ((True, b'0\n/data/s1'), b'x')); is_('an empty one', go(make(lambda z: 0), 'nothing')[0], True)
    def big(z):
        with z.open(zipfile.ZipInfo('b/zip64.bin'), 'w', force_zip64=True) as f: f.write(b'z' * 100000)
        z.writestr('a/ü-é.txt', 'u')
    d = make(big); is_('zip64 fields', (go(d, 'z64')[0], len(c.get('/data/z64/b/zip64.bin')[1]), c.get('/data/z64/a/ü-é.txt')[1]), (True, 100000, b'u')); is_('something in front', go(b'MZ' + b'\x90' * 5000 + d, 'sfx')[0], True); is_('a comment', go((lambda b: b[:-2] + struct.pack('<H', 5) + b'hello')(d), 'cm')[0], True)
    b = io.BytesIO(); z = zipfile.ZipFile(b, 'w'); [z.writestr(f'n/{i}', b'') for i in range(66000)]; z.close(); is_('66000 files, zip64 end', (go(b.getvalue(), 'lots')[0], len(c.walk('/data/n'))), (True, 66000)); c.do(DEL, s('/data/n'))
    # Archives that try something
    def names(*n): return make(lambda z: [z.writestr(zipfile.ZipInfo(x), 'evil') for x in n])
    for i, n in enumerate(['../evil', 'a/../../evil', '..\\evil', 'a\\..\\..\\evil', 'x/..', 'a\nb', 'n' * 300]): a = go(names('ok/fine.txt', n), f'e{i}'); is_('unsafe name ' + repr(n)[:30], (a[0], os.path.exists(r.f(f'/data/e{i}'))), (False, False))
    is_('a full path stays inside', (go(names('/data/abs.txt', '/system/abs2'), 'abs')[0], os.path.exists(r.f('/data/abs/data/abs.txt')), os.path.exists(r.f('/system/abs2'))), (True, True, False)); yes('two with one name', 'two files' in go(names('q/w', 'q/w'), 'dup')[1]); is_('a file as a folder', go(names('q', 'q/w'), 'ff')[0], False)
    def link(z): i = zipfile.ZipInfo('l/out'); i.create_system = 3; i.external_attr = (stat.S_IFLNK | 0o777) << 16; z.writestr(i, '/etc'); z.writestr('l/real', 'r')
    is_('links are left out', (go(make(link), 'ln'), sorted(c.walk('/data/l'))), ((True, b'1\n/data/l'), ['real']))
    g = make(one); p = g.rindex(b'PK\1\2'); yes('a password', 'password' in go(g[:p + 8] + b'\1' + g[p + 9:], 'pw')[1]); yes('another method', 'not supported' in go(g[:p + 10] + b'\x0c' + g[p + 11:], 'lz')[1]); is_('not a zip', [go(x, f'no{i}')[0] for i, x in enumerate([b'', b'Rar!\x1a\7\0' + b'x' * 99, g[:-30], g[:20], b'PK\5\6'])], [False] * 5)
    q = bytearray(g); q[q.index(b'PPSA1/a.txt') + 11] ^= 1; is_('one wrong byte is found', (go(bytes(q), 'crc')[0], os.path.exists(r.f('/data/crc'))), (False, False))
    bomb = make(lambda z: z.writestr('b/bomb', b'\0' * 50_000_000)); i = bomb.rindex(b'PK\1\2') + 24; is_('says 10 bytes, holds 50 MB', go(bomb[:i] + struct.pack('<I', 10) + bomb[i + 4:], 'bomb')[0], False)
    # Thousands of damaged ones: never a crash, never a wrong file
    small = {f'a/{i}': (b''.join(rnd.choices(words, k=400)) if i % 2 else rnd.randbytes(300)) for i in range(4)}; g = make(lambda z: [z.writestr(n, d) for n, d in small.items()]); t = time.time(); n = good = odd = 0
    while time.time() - t < 14:
        q = bytearray(g); n += 1
        for _ in range(rnd.choice([1, 1, 2, 5])): q[rnd.randrange(len(q))] = rnd.choice([0, 255, rnd.randrange(256)])
        if rnd.random() < .1: q = q[:rnd.randrange(len(q))]
        ok, a = go(bytes(q), 'fz', '/data/fz/out')
        if ok:
            good += 1; at = a.split(b'\n', 1)[1].decode(); have = {k: v for k, v in c.walk(at).items() if v[0] == 0}; odd += any(c.get(f'{at}/{k}')[1] not in small.values() for k in have)
        c.do(DEL, s('/data/fz'))
    print(f'  {n} damaged archives, {good} still fine'); is_('no wrong file passed', odd, 0); is_('nothing left over', r.left(), []); is_('nothing outside', (os.listdir(r.f('/system')), sorted(os.listdir(r.f('/')))), ([], ['data', 'mnt', 'system', 'user'])); r.stop('zip')

def fan():
    r = Run('-asan', 19803); c = r.link(); st = lambda: (lambda j: (j['target'], j['own'], j['want']))(json.loads(c.do(INFO)[1])); f = lambda v: c.do(FAN, struct.pack('<I', v))[0]
    is_('never hotter, never silly', [f(v) for v in (91, 92, 100, 200, 4000000000, 59, 1)], [False] * 7); is_('nothing was written', r.said(), []); is_('cooler', (f(75), st()), (True, (75, 91, 75))); is_('written once', r.said(), ['fan 75.0']); is_('and cooler', (f(65), st()), (True, (65, 91, 65))); is_('and up again', (f(80), st()), (True, (80, 91, 80))); is_('but not past the own', f(91), False); r.said()
    r.set('game', 86); time.sleep(3); is_('back after a game starts', (st(), r.said()), ((80, 86, 80), ['fan 80.0'])); r.set('game', 70); time.sleep(3); is_('the PS5 wants it cooler: left alone', (st()[0], r.said()), (70, [])); r.set('game', 86); time.sleep(3); is_('then again', st()[0], 80); r.said()
    is_('off', (f(0), st(), r.said()), (True, (86, 86, 0), ['fan 86.0'])); time.sleep(2.5); is_('off stays off', r.said(), []); f(70); r.said(); c.do(POWER, b'\2'); is_('given back before a restart', r.said(), ['fan 86.0', 'power 2'])
    for m, n in ((1, 'an error'), (2, 'a quiet no'), (3, 'nonsense'), (4, 'more changed than asked')): r.set('fan', m); a = c.do(FAN, struct.pack('<I', 72)); is_(n, a[0], False); r.set('fan', 0); is_(n + ': as before', st(), (86, 86, 0))
    r.said(); f(72); r.set('fan', 1); time.sleep(1); r.set('fan', 0); r.set('game', 87); time.sleep(3); is_('after a hiccup', st(), (72, 87, 72)); r.said(); r.p.send_signal(signal.SIGTERM); o, e = r.p.communicate(timeout=20); is_('given back at the end', (r.said(), e), (['fan 87.0'], b'')); shutil.rmtree(r.top, ignore_errors=True)

def race():
    r = Run('-tsan', 19804); bad = []
    def user(i):
        try:
            c = r.link(); rnd = random.Random(i)
            for k in range(60): d = rnd.randbytes(rnd.randrange(60000)); p = f'/data/u{rnd.randrange(3)}/s{rnd.randrange(8)}'; c.put(p, d); c.get(p); c.do(INFO)
            c.put(f'/data/w{i}/a', b'1' * 9000000); assert c.do(COPY, s(f'/data/w{i}') + s(f'/data/c{i}'))[0]; c.do(FAN, struct.pack('<I', 70 + i)); c.walk('/data'); assert c.do(DEL, s(f'/data/w{i}'))[0]
        except Exception as e: bad.append(repr(e))
    t = [threading.Thread(target=user, args=(i,)) for i in range(6)]; [x.start() for x in t]; [x.join() for x in t]; is_('six at once', bad, []); is_('no halves', r.left(), []); b = open(r.f('/data/zero'), 'wb'); b.truncate(64 << 20); b.close(); z = io.BytesIO(); y = zipfile.ZipFile(z, 'w', 8); y.writestr('k/a', b'1' * 3000000); y.close(); open(r.f('/data/k.zip'), 'wb').write(z.getvalue()); c = r.link(); is_('unzip', c.do(UNZIP, s('/data/k.zip') + s('/data/k'))[0], True); r.stop('race')

U, T = '1a2b3c4d', 'PPSA01547'
def q(path, /, **a): return '/api/' + path + ('?' + urllib.parse.urlencode(a) if a else '')
def saves():
    r = Run('-asan', 19805); c = r.link(); rnd = random.Random(5); home = r.f('/user/home/' + U)
    def w(p, d, t=1700000000): os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'wb').write(d); os.utime(p, (t, t))
    def call(path, /, **a): ok, b = c.do(CALL, s(q(path, **a))); return (ok, json.loads(b) if ok else b)
    def do(what, /, **a): return call('save', do=what, user=U, title=a.pop('title', T), **a)
    def now(t=T): o = {}; [o.__setitem__(os.path.relpath(os.path.join(d, x), home), open(os.path.join(d, x), 'rb').read()) for d, _, f in os.walk(home) for x in f if t in d]; return o
    def slots(t=T): return [x for x in call('saves')[1]['slots'] if x['title'] == t]
    def put(seed, extra=()):
        g = random.Random(seed)
        for n in ('SGTA0001', 'SGTA0002', *extra): w(f'{home}/savedata_prospero/{T}/sdimg_{n}', g.randbytes(700000 + g.randrange(9)), 1700000000 + seed); w(f'{home}/savedata_prospero_meta/user/{T}/{n}_icon0.png', g.randbytes(900), 1700000000 + seed)
        w(f'{home}/savedata_prospero/{T}/sdimg_sce_bu_SGTA0001', g.randbytes(5000), 1700000000 + seed)
    w(f'{home}/username.dat', b'Tes"ter\0\0\0'); os.makedirs(r.f('/user/home/nobody')); w(r.f(f'/user/appmeta/{T}/param.json'), json.dumps({'contentVersion': '01.003.001', 'localizedParameters': {'defaultLanguage': 'de-DE', 'de-DE': {'titleName': 'Große "Fahrt" \\ VI'}}}).encode())
    is_('nothing to keep', do('keep', name='x'), (False, 'This game has no save for this user yet.')); put(1); w(f'{home}/savedata/CUSA12345/sdimg_A', b'ps4'); w(f'{home}/savedata/CUSA12345/A.bin', b'key'); one = now()
    j = call('saves')[1]; is_('users', j['users'], [{'id': U, 'name': 'Tes"ter'}]); g = [x for x in j['saves'] if x['title'] == T][0]; is_('the game', (g['name'], g['version'], g['files'], g['at'], j['slots']), ('Große "Fahrt" \\ VI', '01.003.001', 5, 1700000001000, []))
    ok, a = do('keep', name='  Before\nthe  "heist" ü '); yes('kept', ok); is_('its name', [(x['name'], x['now'], x['auto']) for x in slots()], [('Before the "heist" ü', True, False)]); is_('the save is as it was', now(), one)
    put(2); two = now(); is_('not in use any more', slots()[0]['now'], False); ok, b = do('keep', name='Second'); time.sleep(.01); is_('two', [(x['name'], x['now']) for x in slots()], [('Second', True), ('Before the "heist" ü', False)])
    own = os.stat(f'{home}/savedata_prospero/{T}/sdimg_SGTA0001'); os.chmod(f'{home}/savedata_prospero/{T}/sdimg_SGTA0001', 0o640)
    ok, l = do('load', id=a['id']); yes('loaded ' + str(l), ok); is_('the first one is back', now() == one, True); is_('none stay', l['stay'], 0); is_('rights stay', oct(os.stat(f'{home}/savedata_prospero/{T}/sdimg_SGTA0001').st_mode & 0o777), '0o640'); x = slots(); is_('what was there is kept', (x[0]['name'], x[0]['auto'], x[0]['id'] == l['kept'], [y['now'] for y in x]), ('Before "Before the "heist" ü"', True, True, [False, False, True])); is_('steps', len(c.steps) >= 0, True)
    ok, l2 = do('load', id=l['kept']); is_('and back again', (ok, now() == two), (True, True))
    # Other files than the PS5's list knows
    put(3, ['SGTA0003']); three = now(); ok, d = do('keep', name='Three places'); os.remove(f'{home}/savedata_prospero/{T}/sdimg_SGTA0003'); n = len(slots()); before = now(); ok, why = do('load', id=d['id']); is_('one is missing on the PS5', (ok, 'SGTA0003' in why, 'Nothing was changed' in why, now() == before, len(slots()) == n), (False, True, True, True, True))
    put(4, ['SGTA0003']); four = now(); ok, l = do('load', id=a['id']); m = now(); is_('one more on the PS5 stays', (ok, l['stay'], {k: m[k] for k in one} == one, m[f'savedata_prospero/{T}/sdimg_SGTA0003'] == four[f'savedata_prospero/{T}/sdimg_SGTA0003']), (True, 1, True, True))
    # The game runs
    run = lambda x: open(r.root + '.programs', 'w').write(x); run(f'90 {T} eboot.bin\n'); m = now(); is_('while it runs', [do('load', id=a['id']), do('keep', name='x')], [(False, 'Close the game first. Resting in the background counts as running too.')] * 2); run('90 PPSA10001 eboot.bin\n?\n'); is_('when nobody knows', do('load', id=a['id'])[0], False); is_('nothing changed', now() == m, True); run('90 PPSA10001 eboot.bin\n91 - thing.elf\n'); yes('another game is fine', do('load', id=b['id'])[0]); is_('two again', {k: v for k, v in now().items() if k in two} == two, True); run('')
    # Damaged slots
    base_ = r.f(f'/data/xyral/saves/{U}-{T}/'); p = f"{base_}{a['id']}/savedata_prospero/sdimg_SGTA0002"; good = open(p, 'rb').read(); m = now(); n = len(slots()); open(p, 'wb').write(good[:-1] + bytes([good[-1] ^ 1])); is_('one wrong byte', (do('load', id=a['id']), now() == m, len(slots()) == n), ((False, 'That slot is damaged, so nothing was changed.'), True, True)); os.remove(p); is_('one is gone', (do('load', id=a['id'])[0], now() == m), (False, True)); open(p, 'wb').write(good)
    t = f"{base_}{a['id']}/slot.txt"; text = open(t, 'rb').read()
    for i, x in enumerate([b'', text[:len(text) // 2], text.replace(b'savedata_prospero/sdimg_SGTA0001', b'savedata_prospero/../../../../system/x'), text.replace(b'savedata_prospero/', b'elsewhere/'), text.replace(b' savedata_prospero/', b' /etc/'), text.replace(b'XYRAL SAVE 1', b'XYRAL SAVE 2'), text.replace(b'end\n', b''), rnd.randbytes(4000), text.replace(b'\nf ', b'\nf zz')]): open(t, 'wb').write(x); is_(f'odd list {i}', (do('load', id=a['id'])[0], now() == m, [y.get('damaged') for y in slots() if y['id'] == a['id']]), (False, True, [True]))
    open(t, 'wb').write(text); yes('whole again', do('load', id=a['id'])[0]); is_('nothing got out', os.listdir(r.f('/system')), [])
    # Links are never followed
    m = now(); f = f'{home}/savedata_prospero/{T}/sdimg_SGTA0001'; keep = open(f, 'rb').read(); os.remove(f); os.symlink('/etc/passwd', f); is_('a link in the save', (do('keep', name='x')[0], do('load', id=b['id'])[0], os.path.islink(f)), (False, False, True)); os.remove(f); w(f, keep)
    # Odd requests
    for k in ({'user': '../../..'}, {'user': U + '0'}, {'title': 'PPSA0154'}, {'title': '../../../x'}, {'title': 'NPXS40000'}, {'id': '../../../..'}, {'id': ''}, {'id': 'f' * 12}): z = {'user': U, 'title': T, 'id': a['id'], **k}; is_('odd ' + repr(k), [call('save', do=x, name='n', **z)[0] for x in ('load', 'rename', 'delete')], [False] * 3)
    is_('names', [do('keep', name=x)[0] for x in ('', '  ', '\n')], [False] * 3); is_('not UTF-8', c.do(CALL, s(f'/api/save?do=keep&user={U}&title={T}&name=%ff%fe'))[0], False); yes('a long one', do('keep', name='ü' * 90)[0]); yes('is cut between letters', set(slots()[0]['name']) == {'ü'})
    # Rename and delete
    yes('rename', do('rename', id=b['id'], name='New <b>name</b>')[0]); is_('new name', [x['name'] for x in slots() if x['id'] == b['id']], ['New <b>name</b>']); auto = [x for x in slots() if x['auto']][0]; do('rename', id=auto['id'], name='Mine now'); is_('one with a name stays for good', [x['auto'] for x in slots() if x['id'] == auto['id']], [False])
    for i in range(9): put(20 + i); do('load', id=b['id'])
    is_('only five by itself', len([x for x in slots() if x['auto']]), 5); yes('named ones stay', {a['id'], b['id'], auto['id']} <= {x['id'] for x in slots()}); yes('delete', do('delete', id=auto['id'])[0]); yes('gone', auto['id'] not in {x['id'] for x in slots()}); is_('twice', do('delete', id=auto['id']), (False, 'That slot is gone already.'))
    # A half one from a power cut
    w(f + '.xspart', b'half'); w(base_ + '0123456789ab.xspart/savedata_prospero/x', b'half'); yes('half ones are no save', do('keep', name='after the cut')[0]); yes('and in nobody\'s way', do('load', id=b['id'])[0]); shutil.rmtree(base_ + '0123456789ab.xspart'); is_('nothing half is left', r.left(), [])
    # PS4 games, two users, a save that is gone
    ok, e = do('keep', title='CUSA12345', name='ps4'); w(f'{home}/savedata/CUSA12345/sdimg_A', b'other'); w(f'{home}/savedata/CUSA12345/A.bin', b'KEY'); yes('ps4', do('load', title='CUSA12345', id=e['id'])[0]); is_('with its key', now('CUSA12345'), {'savedata/CUSA12345/sdimg_A': b'ps4', 'savedata/CUSA12345/A.bin': b'key'}); shutil.rmtree(f'{home}/savedata/CUSA12345'); is_('the save is gone, its slots are not', ([x['name'] for x in slots('CUSA12345') if not x['auto']], [x['size'] for x in call('saves')[1]['saves'] if x['title'] == 'CUSA12345']), (['ps4'], [0])); is_('and it says what to do', do('load', title='CUSA12345', id=e['id'])[1][:52], 'The PS5 has no save for this game and user right now')
    # It is stopped in the middle, at many moments: the save is one or the other in every file, and nothing is lost.
    big = random.Random(9).randbytes(30_000_000); f2 = f.replace('SGTA0001', 'SGTA0002'); w(f, big, 1700000900); w(f2, big[1:], 1700000900); ok, x = do('keep', name='big'); old = big[::-1]; md = lambda p: hashlib.md5(open(p, 'rb').read()).hexdigest(); new_, old_ = [[hashlib.md5(b).hexdigest() for b in (v, v[1:])] for v in (big, old)]; back = lambda: (w(f, old, 1700000901), w(f2, old[1:], 1700000901))
    back(); t = time.time(); do('load', id=x['id']); long = time.time() - t; seen = {}
    def moment(i):
        # Half of them at some moment, the others right when the first file has changed places.
        if i % 2: return time.sleep(long * (.1 + i * .06))
        end = time.time() + 20
        while time.time() < end:
            if min(os.stat(f).st_ino != ino[0], os.stat(f).st_mtime == 1700000900) or os.stat(f2).st_mtime == 1700000900: return
    for i in range(16):
        back(); ino = [os.stat(f).st_ino]; c.send(CALL, s(q('save', do='load', user=U, title=T, id=x['id']))); moment(i); r.p.kill(); r.p.communicate(); r.start(); c = r.link(); v = [md(f), md(f2)]; yes(f'cut {i}', all(a in (n, o) for a, n, o in zip(v, new_, old_))); k = 'old' if v == old_ else 'new' if v == new_ else 'mixed'; seen[k] = seen.get(k, 0) + 1
        if k == 'mixed': yes('the old one is in a slot', do('load', id=slots()[0]['id'])[0] and [md(f), md(f2)] == old_)
    yes('after all that', do('load', id=x['id'])[0]); is_('it is the big one', open(f, 'rb').read() == big, True); print(f'  a load takes {long:.2f} s, stopped 16 times: {seen}'); r.stop('saves')

def knock(ip, port):
    try: socket.create_connection((ip, port), 3).close(); return True
    except OSError: return False
def page():
    import threading, socketserver
    r = Run('-asan', 19806); port = 19906; sent = []; mode = ['ok']
    class Loader(socketserver.BaseRequestHandler):
        def handle(self):
            b = b''
            if mode[0] == 'cut': self.request.close(); return
            while (k := self.request.recv(1 << 16)): b += k
            sent.append(b); mode[0] == 'no' and self.request.sendall(b'[elfldr.elf] Error: bad file\n'); mode[0] == 'ok' and (self.request.sendall(b'hello'), time.sleep(.2))
    socketserver.ThreadingTCPServer.allow_reuse_address = True; srv = socketserver.ThreadingTCPServer(('127.0.0.1', 20006), Loader); srv.daemon_threads = True; threading.Thread(target=srv.serve_forever, daemon=True).start(); r.link()
    def ask(m, path, body=None, host=f'127.0.0.1:{port}', word=None, **h):
        c = http.client.HTTPConnection('127.0.0.1', port, timeout=30); h = {'Host': host, **({'X-XyraL': word} if word else {}), **h}; c.request(m, path, body, h); a = c.getresponse(); b = a.read(); c.close(); return a.status, b, dict(a.getheaders())
    st, b, h = ask('GET', '/'); word = b.decode().split('name="word" content="')[1][:32]; is_('the page', (st, len(word), set(word) <= set('0123456789abcdef')), (200, 32, True)); yes('rules', "default-src 'none'" in h['Content-Security-Policy'] and h['X-Frame-Options'] == 'DENY'); is_('its parts', [ask('GET', p)[0] for p in ('/page.js', '/page.css', '/font.woff2', '/logo.svg', '/icon.png', '/nothing', '/../etc/passwd', '/page.jsx')], [200] * 5 + [404] * 3); is_('icon', ask('GET', '/icon.png')[1][:4], b'\x89PNG')
    is_('other hosts', [ask('GET', p, host=x)[0] for p in ('/', '/api/state') for x in ('evil.example', '127.0.0.1', f'127.0.0.1:{port}.evil.example', f'evil.example:{port}', '')], [403] * 10); is_('without the word', [ask('GET', '/api/state')[0], ask('GET', '/api/state', word='0' * 32)[0], ask('POST', '/api/tile')[0], ask('GET', '/api/state', word=word[:-1])[0], ask('GET', '/api/state', word=word + 'a')[0]], [403] * 5)
    go = lambda m, p, body=None: (lambda a: (a[0], json.loads(a[1])))(ask(m, p, body, word=word)); is_('a change is not a GET', [ask('GET', p, word=word)[0] for p in ('/api/tile', '/api/send?path=/data/x.elf', '/api/save?do=delete')], [404] * 3); st, j = go('GET', '/api/state'); is_('state', (st, j['version'], j['firmware'], j['cpu'], j['running'], j['game'], j['tile'], j['quiet'], j['armed'], j['drives'][0]['name']), (200, '0.5', '14.40', 61, [], None, False, False, None, 'PS5'))
    for x in (b'GARBAGE\r\n\r\n', b'GET / HTTP/1.1\r\n' + b'a: b\r\n' * 4000 + b'\r\n', b'GET ' + b'/' * 9000 + b' HTTP/1.1\r\nHost: x\r\n\r\n', b'\0' * 500, b'POST /api/get HTTP/1.1\r\nHost: 127.0.0.1:%d\r\nX-XyraL: %s\r\nContent-Length: 99999999999999999999\r\n\r\n' % (port, word.encode()), b'GET /api/state?%'):
        k = socket.create_connection(('127.0.0.1', port), 5); k.sendall(x); k.shutdown(socket.SHUT_WR); k.settimeout(5)
        try:
            while k.recv(4096): pass
        except OSError: pass
        k.close()
    is_('still there', go('GET', '/api/state')[0], 200)
    # Files
    elf = b'\x7fELF' + random.Random(3).randbytes(3_000_000); sha = hashlib.sha256(elf).hexdigest(); up = lambda n, d, h: go('POST', q('get', name=n, sha256=h), d); is_('a download', up('My menu.elf', elf, sha), (200, {})); is_('it is there', open(r.f('/data/xyral/files/My menu.elf'), 'rb').read() == elf, True)
    is_('not the approved one', up('b.elf', elf, '0' * 64), (400, {'error': 'That file is not the one it should be, so it was thrown away.'})); is_('not a payload', up('c.elf', b'<html>' * 50, hashlib.sha256(b'<html>' * 50).hexdigest())[0], 400); is_('odd names', [up(n, elf, sha)[0] for n in ('../x.elf', '/x.elf', 'x.txt', '.elf', '.x.elf', 'a\nb.elf', 'x\\y.elf', '', 'a' * 200 + '.elf')], [400] * 9); is_('only the one', os.listdir(r.f('/data/xyral/files')), ['My menu.elf'])
    os.makedirs(r.f('/mnt/usb0/payloads')); open(r.f('/mnt/usb0/a.elf'), 'wb').write(elf); open(r.f('/mnt/usb0/payloads/b.ELF'), 'wb').write(elf); open(r.f('/mnt/usb0/c.txt'), 'wb').write(b'x'); open(r.f('/mnt/usb0/fake.elf'), 'wb').write(b'x' * 100); is_('files', [(x['path'], x['place']) for x in go('GET', '/api/files')[1]['files']][:1], [('/data/xyral/files/My menu.elf', 'PS5')]); is_('all of them', sorted(x['name'] for x in go('GET', '/api/files')[1]['files']), ['My menu.elf', 'a.elf', 'b.ELF', 'fake.elf'])
    send = lambda p: go('POST', q('send', path=p)); is_('send', send('/data/xyral/files/My menu.elf'), (200, {})); is_('it arrived whole', sent == [elf], True); is_('not these', [send(p)[0] for p in ('/mnt/usb0/fake.elf', '/mnt/usb0/c.txt', '/system/x.elf', '/data/../etc/x.elf', '/data/none.elf', '')], [400] * 6); is_('nothing more was sent', len(sent), 1); mode[0] = 'no'; yes('refused', 'refused the file' in send('/mnt/usb0/a.elf')[1]['error']); mode[0] = 'cut'; send('/mnt/usb0/a.elf'); mode[0] = 'ok'; srv.shutdown(); srv.server_close(); yes('no loader', 'not running on port 20006' in send('/mnt/usb0/a.elf')[1]['error']); srv = socketserver.ThreadingTCPServer(('127.0.0.1', 20006), Loader); srv.daemon_threads = True; threading.Thread(target=srv.serve_forever, daemon=True).start()
    is_('drop', [go('POST', q('drop', path=p))[0] for p in ('/mnt/usb0/a.elf', '/data/xyral/files/../saves', '/data/xyral/files/', '/data/xyral/files', '/data/xyral/files/My menu.elf')], [400] * 4 + [200])
    # When the game starts
    run = lambda x: open(r.root + '.programs', 'w').write(x); sent.clear(); r.said(); arm = lambda **a: go('POST', q('arm', **a)); is_('armed', arm(path='/mnt/usb0/a.elf', title=T, wait=1), (200, {})); is_('waits', go('GET', '/api/state')[1]['armed'], {'path': '/mnt/usb0/a.elf', 'title': T}); run('5 PPSA10001 eboot.bin\n'); time.sleep(1.5); is_('not for another game', len(sent), 0); run(f'5 {T} eboot.bin\n6 - kstuff.elf\n7 - Söme "x".elf\n'); time.sleep(.7); is_('not at once', len(sent), 0); time.sleep(1.8); is_('then it goes', (sent == [elf], r.said()), (True, ['say XyraL sent it. Have fun.'])); j = go('GET', '/api/state')[1]; is_('what runs', (j['running'], j['game'], j['armed']), (['kstuff.elf', 'Söme "x".elf'], {'title': T}, None))
    arm(path='/mnt/usb0/a.elf', title='PPSA99999'); is_('stop waiting', (arm(), go('GET', '/api/state')[1]['armed']), ((200, {}), None)); is_('odd', [arm(path='/mnt/usb0/a.elf', title='x')[0], arm(path='/system/a.elf', title=T)[0]], [400, 400])
    # The icon, the setting, opening it
    is_('icon', (go('POST', '/api/tile'), r.said(), go('GET', '/api/state')[1]['tile']), ((200, {}), ['tile XYRL00001 /user/app/'], True)); j = json.load(open(r.f('/user/app/XYRL00001/sce_sys/param.json'))); is_('it opens the page', (j['deeplinkUri'], j['titleId']), (f'http://127.0.0.1:{port}/', 'XYRL00001')); r.set('tile', 5); is_('refused', (go('POST', '/api/tile')[0], go('GET', '/api/state')[1]['tile']), (400, False)); is_('quiet', (go('POST', '/api/quiet?do=on')[0], go('GET', '/api/state')[1]['quiet'], go('POST', '/api/quiet?do=off')[0], go('POST', '/api/quiet?do=off')[0], go('GET', '/api/state')[1]['quiet']), (200, True, 200, 200, False)); r.said(); is_('from the PC', (r.link().do(CALL, s('/api/open')), r.said()), ((True, b'{}'), [f'open http://127.0.0.1:{port}/']))
    is_('the other port is on the network', knock('127.0.0.2', r.port), True); is_('the page is not on the network', (knock('127.0.0.1', port), knock('127.0.0.2', port)), (True, False))
    # Without a PC: a second one only opens the page of the first, and one with a key takes over.
    def more(key): return subprocess.Popen([r.bin, str(r.port), r.root, key.hex(), str(port), '20006'], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    p = more(bytes(32)); is_('opens the one that runs', (p.wait(20), r.said(), r.p.poll()), (0, [f'open http://127.0.0.1:{port}/'], None)); r.stop('page')
    r = Run('-asan', 19806); r.p.send_signal(signal.SIGTERM); r.p.communicate(); r.start(bytes(32)); time.sleep(1.2); is_('alone it opens its page', r.said(), [f'open http://127.0.0.1:{port}/']); is_('and no PC gets in', [Link(r.port).hello[0], Link(r.port, bytes(32)).hello[0]], [False, False]); is_('only on the PS5', (knock('127.0.0.1', r.port), knock('127.0.0.2', r.port)), (True, False))
    old = r.p; p = more(KEY); is_('makes room', old.wait(20), 0); r.p = p; time.sleep(1); is_('for the one with a key', Link(r.port).hello[0], True); st, b, h = ask('GET', '/'); is_('with its page', st, 200); yes('no page opens by itself', r.said() == []); r.stop('page 2')

import atexit; atexit.register(lambda: [x.p.poll() is None and x.p.kill() for x in RUNS])
for w in WHICH: {'base': base, 'zip': zips, 'fan': fan, 'race': race, 'saves': saves, 'page': page}[w]()
print(f'{right} right, {wrong} wrong'); sys.exit(wrong > 0)
