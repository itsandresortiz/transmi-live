#!/usr/bin/env python3
"""Saca todas las versiones del ícono de la app a partir del dibujo original (tools/data/icono-app.webp).

  icon.png                 iPhone y Android viejos: fondo hasta los bordes (el teléfono recorta las esquinas)
  icon-dark.png            iPhone en modo oscuro: solo el bus; el fondo oscuro lo pone el teléfono
  icon-tinted.png          iPhone con íconos teñidos: en grises
  adaptive-icon.png        Android: el bus solo, dentro de la zona que ningún teléfono recorta
  adaptive-background.png  Android: el fondo
  adaptive-mono.png        Android con íconos temáticos: la silueta
  splash-bus.png           imagen de arranque, y splash-frame.png el mismo bus con la ventana abierta (ver src/ui/Launch.tsx)
  apps/web/public          favicon.png (pestaña), apple-touch-icon.png, icon-192/512.png y el ícono dentro de og.png (la imagen al compartir)

Uso: python3 tools/app-icon.py   (necesita Pillow y numpy)
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "apps/mobile/assets")
N = 1024
SRC = Image.open(os.path.join(ROOT, "tools/data/icono-app.webp")).convert("RGBA")
A = np.asarray(SRC).astype(float)
H, W = A.shape[:2]
YY, XX = np.mgrid[0:H, 0:W]
BOX = (346, 340, 892, 904)                   # el bus en el dibujo original (izquierda, arriba, derecha, abajo)
HOLE = (404, 424, 852, 712)                  # la parte de la ventana que se abre en la pantalla de arranque

def background():
    """El degradado del fondo, liso y hasta las esquinas: se ajusta a los puntos del dibujo que no son bus."""
    ok = (A[..., 3] > 250) & ((XX < 300) | (XX > 940) | (YY < 300) | (YY > 960)) & (XX > 165) & (XX < 1072) & (YY > 165) & (YY < 1098)
    x, y = (XX - W / 2) / 500, (YY - H / 2) / 500
    terms = [np.ones_like(x), x, y, x * x, x * y, y * y]
    M, B = np.stack([t[ok] for t in terms], 1), np.stack(terms, -1)
    return np.clip(np.stack([B @ np.linalg.lstsq(M, A[..., k][ok], rcond=None)[0] for k in range(3)], -1), 0, 255)

BG = background()
LIT = np.clip((A[..., :3].max(-1) - 55) / 70, 0, 1) * (XX >= BOX[0] - 2) * (XX < BOX[2] + 2) * (YY >= BOX[1] - 2) * (YY < BOX[3] + 2)

def silhouette():
    """Qué puntos son bus: lo iluminado y, fila por fila, lo que queda entre sus dos lados (el vidrio es casi del color del fondo)."""
    m = LIT.copy()
    left, right = {}, {}
    for y in range(BOX[1], 876):
        xs = np.where((LIT[y] > 0.5) & (XX[y] >= (385 if 455 <= y <= 700 else 0)))[0]
        if len(xs): left[y], right[y] = xs[0], xs[-1]
    for y in range(490, 660): left[y], right[y] = 385, max(right.get(y, 0), 871)      # los postes de los lados se van oscureciendo hacia arriba
    for y in range(700, 800):                # los faros van en un panel oscuro: ahí el borde se une en línea recta
        f = (y - 700) / 100
        left[y], right[y] = left[700] + f * (left[800] - left[700]), right[700] + f * (right[800] - right[700])
    for y in left: m[y, int(left[y]):int(right[y]) + 1] = 1
    return Image.fromarray((m * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(0.7))

SIL = silhouette()
def bus(mask=SIL):
    im = Image.fromarray(A[..., :3].astype("uint8")).convert("RGBA"); im.putalpha(mask)
    return im.crop(BOX)

def placed(im, height, canvas=None):
    """El bus centrado en un cuadro de N×N con ese alto."""
    w = round(im.width * height / im.height); im = im.resize((w, height), Image.LANCZOS)
    c = canvas or Image.new("RGBA", (N, N)); c.alpha_composite(im, ((N - w) // 2, (N - height) // 2)); return c

def square(side=930):
    """El dibujo original recortado al cuadro, con el fondo prolongado bajo las esquinas redondeadas."""
    edge = Image.fromarray(((A[..., 3] > 250) * 255).astype("uint8")).filter(ImageFilter.MinFilter(25)).filter(ImageFilter.GaussianBlur(9))
    a = np.asarray(edge)[..., None] / 255
    cx, cy = (BOX[0] + BOX[2]) / 2, (BOX[1] + BOX[3]) / 2
    im = Image.fromarray((A[..., :3] * a + BG * (1 - a)).round().astype("uint8"))
    return im.resize((N, N), Image.LANCZOS, box=(cx - side / 2, cy - side / 2, cx + side / 2, cy + side / 2))

def grays():
    """Blanco lo blanco (la T y los faros) y gris claro lo rojo, para que se sigan distinguiendo sin color."""
    white = np.clip((A[..., :3].min(-1) - 60) / 90, 0, 1)
    return np.clip(LIT * (0.62 + 0.38 * white), 0, 1)

def ink():
    """Una sola tinta: sin el resplandor de los faros ni los reflejos del vidrio, que sin color se ven como manchas."""
    red = np.clip((A[..., 0] - A[..., 1:3].max(-1) - 45) / 50, 0, 1)
    white = np.clip((A[..., :3].min(-1) - 165) / 50, 0, 1) * (((YY < 760) & (XX > 345)) | (YY > 760))
    m = Image.fromarray((np.maximum(red, white) * (LIT > 0) * 255).astype("uint8"))
    return m.filter(ImageFilter.MedianFilter(5))

def frame():
    """El bus sin la T y con la ventana abierta."""
    rgb, m = A[..., :3].copy(), np.asarray(SIL).astype(float)
    glass = (YY > 452) & (YY < 752) & (A[..., 0] - A[..., 1:3].max(-1) < 60)
    rgb[glass & (((XX > 398) & (XX < 858)) | (YY < 590))] = 4
    foot = (YY > 720) & (YY < 762) & (XX > 495) & (XX < 700) & (A[..., 1:3].max(-1) > 48) & ~glass      # donde el pie de la T toca lo rojo
    rgb[foot] = (226, 20, 32)
    m[(XX < 385) & (YY > 455) & (YY < 600)] = 0
    hole = Image.new("L", (W * 2, H * 2)); ImageDraw.Draw(hole).rounded_rectangle([v * 2 for v in HOLE], 48, fill=255)
    m *= 1 - np.asarray(hole.resize((W, H), Image.LANCZOS)) / 255
    im = Image.fromarray(rgb.astype("uint8")).convert("RGBA"); im.putalpha(Image.fromarray(m.astype("uint8"))); return im.crop(BOX)

def rounded(im, side):
    """El ícono con esquinas redondas, para donde nadie las recorta (la pestaña del navegador y la imagen al compartir)."""
    m = Image.new("L", (side * 4, side * 4)); ImageDraw.Draw(m).rounded_rectangle((0, 0, side * 4 - 1, side * 4 - 1), side * 0.9, fill=255)
    im = im.convert("RGBA").resize((side, side), Image.LANCZOS); im.putalpha(m.resize((side, side), Image.LANCZOS)); return im

def web(icon):
    pub = os.path.join(ROOT, "apps/web/public")
    for name, side in (("apple-touch-icon.png", 180), ("icon-192.png", 192), ("icon-512.png", 512)):
        icon.convert("RGB").resize((side, side), Image.LANCZOS).save(os.path.join(pub, name), optimize=True)
    rounded(square(690), 96).save(os.path.join(pub, "favicon.png"), optimize=True)      # más de cerca: en la pestaña mide 16 puntos
    og = Image.open(os.path.join(pub, "og.png")).convert("RGBA")
    og.alpha_composite(rounded(square(800), 122), (83, 107)); og.convert("RGB").save(os.path.join(pub, "og.png"), optimize=True)

def save(im, name): im.save(os.path.join(OUT, name), optimize=True)

if __name__ == "__main__":
    icon = square(); save(icon, "icon.png"); web(icon)
    tall = round((BOX[3] - BOX[1]) * N / 930)
    save(placed(bus(), tall), "icon-dark.png")
    g = Image.fromarray((grays() * 255).astype("uint8")).crop(BOX); flat = Image.merge("RGBA", (g, g, g, Image.fromarray((LIT * 255).astype("uint8")).crop(BOX)))
    save(placed(flat, tall, Image.new("RGBA", (N, N), (0, 0, 0, 255))).convert("RGB"), "icon-tinted.png")
    save(placed(bus(), 452), "adaptive-icon.png")
    b = Image.fromarray(BG.round().astype("uint8"))
    b.resize((N, N), Image.BICUBIC, box=(165, 165, 1098, 1098)).save(os.path.join(OUT, "adaptive-background.png"), optimize=True)
    white = Image.new("RGBA", (W, H), (255, 255, 255, 0)); white.putalpha(ink())
    save(placed(white.crop(BOX), 452), "adaptive-mono.png")
    save(bus(), "splash-bus.png"); save(frame(), "splash-frame.png")
