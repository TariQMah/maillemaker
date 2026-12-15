"""Front orthographic proof of alternating tilted rings with shared depth ordering."""
import math

import numpy as np
from PIL import Image, ImageColor


def ring_tile(stock, scale, direction):
    tube = stock["wire_mm"] * scale / 2
    radius = (stock["id_mm"] + stock["wire_mm"]) * scale / 2
    tilt = math.radians(stock["tilt_deg"]) * direction
    pad = math.ceil(radius+tube)+2
    y, x = np.mgrid[-pad:pad+1,-pad:pad+1]
    depth = np.full(x.shape, -np.inf)
    shade = np.zeros(x.shape)
    # Union of small spheres swept along the ring's centerline.
    for t in np.linspace(0,2*np.pi,max(120,math.ceil(6*radius)),endpoint=False):
        dx = x-radius*np.cos(t)*np.cos(tilt)
        dy = y-radius*np.sin(t)
        surface = np.sqrt(np.maximum(0,tube*tube-dx*dx-dy*dy))
        z = -radius*np.cos(t)*np.sin(tilt)+surface
        keep = (surface>0) & (z>depth)
        light = np.maximum(0,(-.38*dx-.54*dy+.75*surface)/tube)
        shade[keep] = (.47 + .61*light + .24*light**12)[keep]
        depth[keep] = z[keep]
    return depth, shade, pad


def woven(grid, palette, stock):
    rows,cols=grid.shape
    sx,sy=stock["pitch_mm"]
    scale=min(10,1800/(cols*sx))
    tiles=[ring_tile(stock,scale,direction) for direction in (1,-1)]
    pad=tiles[0][2]
    width=round((cols-1)*sx*scale)+2*pad+1
    height=round((rows-1)*sy*scale)+2*pad+1
    canvas=np.full((height,width,3),[49,49,52],np.uint8)
    depth=np.full((height,width),-np.inf,np.float32)
    colors=np.array([ImageColor.getrgb(c) for c in palette])
    for r,row in enumerate(grid):
        z,shade,_=tiles[r%2]
        y=round(r*sy*scale)
        for c,index in enumerate(row):
            if index<0:
                continue
            x=round((c+.5*(r%2))*sx*scale)
            section=np.s_[y:y+z.shape[0],x:x+z.shape[1]]
            visible=z>depth[section]
            depth[section][visible]=z[visible]
            rgb=colors[index]*shade[visible,None]+8*np.maximum(0,shade[visible,None]-.9)
            canvas[section][visible]=np.clip(rgb,0,255).astype(np.uint8)
    image=Image.fromarray(canvas)
    image.thumbnail((1050,850),Image.Resampling.LANCZOS)
    return image
