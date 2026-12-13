"""The city of the chained sun. Z up, mouths open toward -Y."""
import bmesh
import os
import sys
import random
from math import cos, sin, tau, pi
sys.path.append(os.path.dirname(__file__))
from common import (reset, paint, hex_color, mix, smooth, cylinder, box, ico, tube, torus,
                    from_bmesh, prism, lancet, place, join, export, bake_ao)
from rift import Assembly, polar, escarpment

reset()
rand = random.Random(146).uniform
night, stone = "#18142e", "#44385c"
amber, glass = "#ff8937", "#f93636"

def finish(m, name, occlude=False):
    obj = smooth(join(m.parts,name), 31)
    if occlude:
        bake_ao(obj, 8, strength=.76, samples=12)
    return obj

def tracery(m, tier, index, angle, radius, z, h):
    """A recessed lancet with splayed stone jambs and individually cut arch stones."""
    width = min(radius * .46, 36)
    wall = radius * cos(pi/8)
    sill = z + 6
    height = h - 13
    depth = width * .34
    rng = random.Random(100*tier + index)
    # Each ring has an independent cross section. The inner edge catches firelight.
    rings = [(.55, 0, "#562d38"), (.61, .58, "#8a514d"), (.65, .68, "#53303a"),
             (.72, .72, "#372232"), (.76, .95, "#a27870"), (.83, 1, "#72555a"),
             (.94, .83, "#463243"), (1, .93, "#85636b"), (1.08, .75, "#503745"),
             (1.15, -.1, "#281f2f")]
    bm = bmesh.new()
    colors = []
    def quad(points, color, value):
        face = bm.faces.new([bm.verts.new(p) for p in points])
        face.material_index = 0
        colors.append(tuple(c * value for c in hex_color(color)))
    # Keep the spring line common to all stones so the archivolts fan out.
    profiles = [lancet(width*w, height-(1.15-w)*width*.866, 5) for w,_,_ in rings]
    for j in range(1, len(profiles[0])):
        k = (j+1) % len(profiles[0])
        value = rng.uniform(.68,1.25)
        setback = rng.uniform(-.06,.06)
        def vertex(layer, end):
            u,v = profiles[layer][end]
            return ((rings[layer][1]+setback)*depth, u, v)
        for layer,(_,_,col) in enumerate(rings[:-1]):
            quad([vertex(layer,j), vertex(layer+1,j), vertex(layer+1,k), vertex(layer,k)],col,value)
        for end in (j,k):
            for layer in range(1,len(rings)-1):
                a,b = vertex(layer,end), vertex(layer+1,end)
                quad([a,b,(b[0]-1,*b[1:]),(a[0]-1,*a[1:])],"#291c29",.7)
    obj = place(from_bmesh("arch",bm),angle,wall,sill)
    m.parts.append(paint(obj,lambda p,n,s,i:colors[i]))
    # Stone mullions divide the opening. The embers sit far behind the outer moulding.
    w = width*.59
    length = height-.56*width*.866
    panel = place(prism(lancet(w,length,5),.9,"glow"),angle,wall-.5,sill)
    hot = "#e94421" if (tier+index)%4 else "#742237"
    m.parts.append(paint(panel,lambda p,*_:mix(hex_color(hot),hex_color("#1e0d1d"),
                                              min(1,max(0,(p.z-sill)/length))**.4)))
    for sign in [-1,1]:
        def point(u,v,d):
            return ((wall+d)*cos(angle)-u*sin(angle),(wall+d)*sin(angle)+u*cos(angle),sill+v)
        m.beam([point(0,0,1.3),point(0,length*.53,1.3),point(sign*w*.15,length*.69,1.5),
                point(sign*w*.42,length*.76,1.6)],w*.045,"#281625","matte")
        m.beam([point(sign*width*.47,0,depth*.81),point(sign*width*.47,height-width,depth*.81)],
               width*.052,"#967473","matte")
    for dz,span,d,col in [(-5,1.08,.66,"#3e2934"),(-3,1.22,1.03,"#8a5e60"),(-1,1.15,1.12,"#593944")]:
        m.add(place(prism([(-width*span/2,0),(width*span/2,0),(width*span/2,2),(-width*span/2,2)],
                          depth*d),angle,wall,sill+dz),col)


def sanctum():
    m=Assembly()
    # Eight stepped faces separated by tapering buttresses and broken pinnacles.
    # Group the lancet galleries in three orders, with a setback above each.
    tiers = [(0,103,92),(86,94,87),(167,88,81),(242,79,75),
             (311,66,79),(384,62,72),(450,58,68),(512,52,64),
             (570,41,57),(621,37,53),(668,33,50),(712,29,44)]
    for tier,(z,r,h) in enumerate(tiers):
        m.shell([(r+5,z),(r,z+8),(r,z+h-6),(r+2,z+h-4),(r+2,z+h),(r*.58,z+h)],
                "#453545","matte",8)
        for i in range(8):
            a=tau*i/8
            face=a+pi/8
            if sin(face) < .4:
                tracery(m,tier,i,face,r,z,h)
            base=polar(a,r+3,z-3)
            m.add(cylinder(6,h+4,5,"matte",base,radius2=3.8),"#382c3c")
            m.add(cylinder(5.6,21+(i*7+tier*3)%26,5,"matte",polar(a,r+3,z+h),radius2=.35),"#302331")
            m.beam([polar(a,r+18,z-10),polar(a,r+8,z+15),polar(a,r+4,z+h-4)],
                   lambda t,_: 7-4*t,"#513a49","matte")
        if tier in (3,7,11):
            m.shell([(r+2,z+h-7),(r+7,z+h-2),(r+7,z+h),(r,z+h+1)],"#694052","matte",8)
    for i in range(8):
        a=i*tau/8
        m.add(cylinder(4,57,5,"matte",polar(a,29,746),radius2=.35),night)
        m.beam([polar(a+pi*t/16,29,z) for t,z in enumerate([750,769,780,769,750])],2.8,stone,"matte")
    # Twisted load-bearing roots tie the stepped galleries together.
    for i in range(8):
        a=tau*i/8
        for sign in [-1,1]:
            path=[polar(a+sign*.085*sin(j*1.7),r+10,z) for j,(z,r,h) in enumerate(tiers)]
            m.beam([polar(a+sign*.12,158,-35),*path],
                   lambda t,a:(14-11*t)*(1+.18*cos(3*a)),"#592f40","matte")
        # Flying buttresses step out from the nave at the two major setbacks.
        for z,r,height in [(0,124,332),(310,84,270)]:
            m.add(cylinder(10,height,6,"matte",polar(a,r,z),radius2=5),night)
            m.add(cylinder(7,64,6,"matte",polar(a,r,z+height),radius2=.25),stone)
            for dz in [0,83,172]:
                m.beam([polar(a,r-dr,z+dz+dh) for dr,dh in [(0,0),(4,45),(16,71),(44,96)]],
                       lambda t,_:6-3*t,"#4c3447","matte")
    # Clusters of unequal spires break the skyline at the foot of the keep.
    for i in range(8):
        a = i*tau/8
        if sin(a) > .1 or sin(a)<-.94:
            continue
        for j in range(3):
            r = 133+29*j
            h = 247-54*j+53*sin(i*14+j)
            p = a+.09*j
            m.add(cylinder(13,h,8,"matte",polar(p,r,0),radius2=10),"#473448")
            for dz,w in [(0,14),(-8,13),(-78,15),(-86,14)]:
                m.add(cylinder(w,4,8,"matte",polar(p,r,h+dz)),"#765661")
            m.add(cylinder(13,66,8,"matte",polar(p,r,h+4),radius2=.18),"#362137")
            for k in range(6):
                u=tau*k/6
                x,y,_=polar(p,r,0)
                m.add(cylinder(2.8,122,5,"matte",(x+12*cos(u),y+12*sin(u),h-94),radius2=.32),"#967073")
    tower = finish(m,"sanctum")
    bake_ao(tower, 28, strength=.91, samples=24, floor=.12)
    return tower


def grasp():
    # A bent forearm, broad palm, opposable thumb and four hooked fingers.
    m=Assembly()
    m.beam([(28,49,-48),(-8,20,-20),(-15,8,-10),(-16,0,0),(-13,1,9),(-10,1,18),(-6,0,35),(1,0,44)],
           lambda t,a:(9-4.5*t)*(1+.08*cos(4*a)),"#593042","matte")
    m.add(ico(1,2,"matte",(2,0,47),scale=(7.8,3.4,8)),"#854458")
    for i,h in enumerate([12,16,17,14]):
        x=-3.5+i*3.6
        spread=(i-1.5)*1.8
        points=[(x,0,50),(x+spread,0,52+h*.45),(x+spread+3,-1,51+h*.84),
                (x+spread+6,-4,51+h),(x+spread+8,-7,49+h)]
        m.beam(points,lambda t,_:2.1-1.42*t,"#a6636d","matte")
        m.beam([(-10+i*1.6,-4.6,23),(-4+i*1.5,-4.1,38),(x,-3.2,47),(x,-2,51)],
               lambda t,_: .48+.45*t,"#a05a62","matte")
        for j in range(3):
            m.add(ico(2.24-j*.45,1,"matte",points[j]),"#a56368")
        tooth(m,[points[-2],points[-1],(x+spread+7,-8,45+h)],1.1,"#6c3345","#d49885","matte")
    m.beam([(5,0,44),(12,-1,47),(15,-4,52),(16,-8,53),(15,-10,52)],
           lambda t,_:3.2-2.5*t,"#965465","matte")
    hand=finish(m,"grasp",True)
    from mathutils import Matrix
    mirror=hand.copy()
    mirror.data=hand.data.copy()
    mirror.data.transform(Matrix.Diagonal((-1,1,1,1)))
    mirror.data.flip_normals()
    mirror.name="grasp_right"
    import bpy
    bpy.context.collection.objects.link(mirror)
    return hand,mirror


def viaduct():
    m=Assembly()
    for side in [-1,1]:
        x=side*49
        m.add(box((8,15,250),"matte",(x,0,-119)),night)
        for y in [-8,8]:
            m.add(cylinder(4,139,7,"matte",(x,y,-134),radius2=2.3),"#65505e")
            for z in [-92,-44,-8,4]:
                m.add(box((11,10,2),"matte",(x,y,z)),stone)
            m.add(cylinder(3,17,6,"matte",(x,y,5),radius2=.18),stone)
        m.add(cylinder(6,29,5,"matte",(x,0,4),radius2=.25),night)
        for y,r,c in [(0,7,"#473347"),(-6,2.5,"#856474"),(6,2.5,"#795e72")]:
            m.beam([(side*u,y,z) for u,z in [(49,-80),(45,-52),(39,-32),(24,-17),(0,-4)]],
                   lambda t,_:r*(1-.46*t),c,"matte")
        for j in range(1,6):
            h=4+j*j*.95
            m.add(box((2,9,h),"matte",(side*j*8,0,-h*.5)),stone)
    m.add(box((100,12,5),"matte",(0,0,-2.5)),stone)
    for j in range(-6,7):
        m.add(box((4,11,3+(j*3)%5),"matte",(7*j,0,1)),stone)
    return finish(m,"viaduct",True)

def tooth(m, path, radius, root, tip, slot="gloss", sides=8):
    obj=tube(path,lambda t,a:radius*(1-t*.99)*(1+.12*cos(a*3)),sides,slot=slot)
    from mathutils import Vector
    base=Vector(path[0])
    span=(Vector(path[-1])-base).length
    m.parts.append(paint(obj,lambda p,*_:mix(hex_color(root),hex_color(tip),min(1,(p-base).length/span))))

def leviathan():
    m=Assembly()
    m.add(ico(1,3,"gloss",scale=(1.04,.65,1.01)),night)
    # Recessed furnace and two asymmetric whorls of translucent-looking enamel.
    for i in range(7):
        r=.75-i*.096
        m.add(torus(r,.065,36,6,"glow" if i>3 else "gloss",(0,-.7+i*.008,0),(pi/2,0,0)),
              ["#99344c","#c14e38","#4b112d","#db3310","#ff4e06","#ffac24","#fff397"][i])
    for i in range(32):
        a=tau*i/32
        reach=rand(.28,.52)
        path=[(r*cos(a+t),-y,r*sin(a+t)) for r,t,y in [(.82,0,.47),(.72,.03,.78),(.57,.09,.95),(reach,.2,.91)]]
        tooth(m,path,.092,"#7a3759","#fff0ac")
    for side in [-1,1]:
        for j in range(4):
            z=.86-j*.42
            x=(1.03-.28*z*z)*side
            m.add(ico(.42,2,"gloss",(x,-.21,z),scale=(.72,1.47,.74)),"#413352")
            m.add(ico(.115,2,"glow",(x,-.81,z),scale=(1.35,.73,.6)),amber)
            tooth(m,[(x,.14,z),(1.45*x,.53,z*1.3),(1.64*x,1.07,z*1.62),(1.57*x,1.8,z*2)],
                  .36,"#742f48","#e0a470")
        for sign in [-1,1]:
            tooth(m,[(side*.77,-.18,sign*.68),(side*1.31,-.77,sign*.87),(side*1.2,-1.52,sign*.86),
                     (side*.85,-1.98,sign*.66),(side*.32,-2.21,sign*.29)],.31,"#8f3c43","#fff0b9")
            tooth(m,[(side*.39,-.11,sign*.93),(side*.67,-.24,sign*1.43),
                     (side*.95,.16,sign*1.77),(side*1.27,1.19,sign*1.95)],.36,stone,"#c48466")
    return finish(m,"maw")

def plate():
    m=Assembly()
    m.add(ico(1,2,"gloss",scale=(.9,.91,.91)),"#6e1829")
    for i in range(9):
        a=tau*i/9
        x,z=cos(a),sin(a)
        m.add(ico(.46,1,"gloss",(.72*x,0,.72*z),scale=(.83,1.38,.8)),stone if i%2 else "#29233e")
        tooth(m,[(.91*x,0,.91*z),(1.13*x,.32,1.13*z),(1.21*x,.85,1.21*z)],.21,stone,"#b67466",sides=5)
        m.add(ico(.1,1,"glow",(.95*x,-.27,.95*z)),glass)
    return finish(m,"plate")

def rib():
    m=Assembly()
    for side in [-1,1]:
        path=[(side*x,y,z) for x,y,z in [(44,0,-19),(35,1,-11),(32,3,1),(31,4,13),(26,5,22),
                                         (17,6,28),(9,7,29),(3,9,26)]]
        tooth(m,path,5.3,"#54203d","#ffd2a1","bone",12)
        for j in range(5):
            x,y,z=path[j]
            m.add(ico(1,2,"bone",(x,y,z),scale=(4.8-j*.58,3.3-j*.3,4.8-j*.5)),"#98545b")
            tooth(m,[(x,y,z),(x-side*5,y-2,z-2),(x-side*9,y-3,z-7)],2.1,"#872f43","#f8ad81","bone")
        m.beam([(x-side*2,y-2,z) for x,y,z in path],.23,"#ff3717","glow")
    return finish(m,"cage")

def caldera():
    m=Assembly()
    for i in range(17):
        a=tau*i/17
        h=rand(.21,.68)
        m.add(cylinder(.3,h,6,"basalt",polar(a,.87,h*.32),(0,.28*cos(a),a),radius2=.17),"#55425d")
        m.add(ico(.18,1,"glow",polar(a,.61,.04)),glass)
    return finish(m,"caldera")

basalt=paint(escarpment(),lambda p,n,s,i:mix(hex_color("#150f2d"),hex_color("#63557a"),min(1,max(0,p.z+.15*n.z))))
export([basalt, sanctum(),*grasp(),viaduct(),leviathan(),plate(),rib(),caldera()],
       sys.argv[sys.argv.index("--")+1])
