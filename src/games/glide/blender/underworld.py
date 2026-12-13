"""The city of the chained sun. Z up, mouths open toward -Y."""
import os
import sys
import random
from math import cos, sin, tau, pi
sys.path.append(os.path.dirname(__file__))
from common import (reset, paint, hex_color, mix, smooth, cylinder, box, ico, tube, torus,
                    lathe, prism, lancet, place, join, export, bake_ao)
from rift import Assembly, polar, escarpment

reset()
rand = random.Random(146).uniform
night, stone, trim, gold = "#18142e", "#44385c", "#796481", "#e59751"
amber, glass, frost = "#ff8937", "#f93636", "#7ef6ff"

def finish(m, name, occlude=False):
    obj = smooth(join(m.parts,name), 31)
    if occlude:
        bake_ao(obj, 8, strength=.76, samples=12)
    return obj

def sanctum():
    m=Assembly()
    # Arched galleries narrow to a crown of eight open talons.
    for z,r,h,n in [(0,44,75,24),(70,32,60,20),(129,21,49,16),(173,14,36,12)]:
        m.shell([(r*1.2,z),(r,z+7),(r*.94,z+h-9),(r*1.16,z+h-3),
                 (r*1.16,z+h),(r*.8,z+h+2)],stone,"matte",n)
        for dz,w,col in [(4,1.07,gold),(h-7,1.05,night),(h-4,1.15,gold),(h-1,1.17,trim)]:
            m.shell([(r*w,z+dz),(r*w,z+dz+1.2)],col,"gloss",n)
        for i in range(n):
            a=tau*(i+.5)/n
            w=r*tau/n*.64
            for width,offset,col,slot in [(w,0,night,"matte"),(w*.64,.5,amber if i%4 else frost,"glow")]:
                m.add(place(prism(lancet(width,h-19-offset*3,3),r*.12,slot),a,r*.89+offset,z+8+offset*2),col)
            m.add(box((2,1,h-19),"gloss",polar(a,r*1.02,z+h*.48),(0,0,a)),gold)
            m.add(cylinder(1.6,h-7,6,"matte",polar(a+pi/n,r,z+h*.51),radius2=.82),trim)
    for i in range(8):
        a=i*tau/8
        # An unbroken load-bearing rib climbs from the foundation to the crown.
        spine=[polar(a+t*.036,r,z) for t,(r,z) in enumerate([(76,0),(59,36),(46,45),(39,91),
              (37,105),(25,136),(23,171),(15,188),(14,211)])]
        m.beam(spine,lambda t,_:8*(1-t)+1.1,night,"matte")
        m.beam([(x*1.11,y*1.11,z) for x,y,z in spine],lambda t,_:2.1-t*1.7,gold)
        for side in [-1,1]:
            path=[polar(a+side*t*.085,r,z) for t,(r,z) in enumerate([(76,0),(65,38),(47,80),(38,95),(31,124)])]
            m.beam(path,lambda t,_:5.8*(1-t)+.25,trim)
        for t in range(12):
            a1=a+tau*t/96
            z=42+6*t/12+i*6
            m.add(box((7,3.8,1.6),"matte",polar(a1,49-(z-42)*.17,z),(0,0,a1)),trim)
            m.add(box((.6,3.8,.54),"glow",polar(a1,52.5-(z-42)*.17,z),(0,0,a1)),amber)
        path=[polar(a+t*.23,r,z) for t,(r,z) in enumerate([(12,193),(15,209),(24,218),(26,233),(22,247),(16,256)])]
        m.beam(path,lambda t,_:4.7*(1-t)+.08,stone)
        m.beam([(x*1.14,y*1.14,z) for x,y,z in path],lambda t,_:1.15*(1-t)+.09,gold)
    for r,z in [(17,208),(19,214),(21,218)]:
        m.rim(r,z,.52,amber)
    return finish(m,"sanctum",True)

def terrace():
    # A stepped block of inhabited cliff, built across the contour of the crater.
    m=Assembly()
    for j in range(3):
        y=10*j
        z=7*j
        m.add(box((54,12,72),"matte",(0,y,z-36)),night)
        m.add(box((55,13,1.5),"gloss",(0,y,z)),trim)
        for i in range(7):
            x=i*7.5-22.5
            h=rand(3,9)
            m.add(box((7,8,h),"matte",(x,y,z+h/2)),stone if i%3 else trim)
            m.add(box((7.5,8.5,.78),"gloss",(x,y,z+h)),night)
            for k in [-2,0,2]:
                m.add(box((.85,.3,1.7),"glow",(x+k,y-4,z+h-2.2)),amber if rand(0,1)>.24 else "#93354b")
            if j==0:
                m.add(place(prism(lancet(4,16),1,"glow"),-pi/2,5.4,-22),glass)
                m.parts[-1].location.x=x
                m.add(box((1,3,48),"matte",(x+3.5,-6,-24)),stone)
    return finish(m,"terrace")

def viaduct():
    m=Assembly()
    for y in [-3,3]:
        for side in [-1,1]:
            m.beam([(side*x,y,z) for x,z in [(51,-72),(48,-39),(41,-26),(29,-16),(0,-6)]],
                   lambda t,_:5.2-3.3*t,stone,"matte")
            m.beam([(side*x,y,z) for x,z in [(50,-53),(45,-28),(29,-13),(0,-4)]],.65,gold)
        m.add(box((101,1.4,2),"matte",(0,y,1)),trim)
        for i in range(-6,7):
            m.add(box((1.5,1.6,5),"matte",(i*8,y,1)),stone)
            m.add(ico(.65,1,"glow",(i*8,y,4)),amber)
    m.add(box((100,7,5),"matte",(0,0,-2.5)),night)
    for i in range(-5,6):
        m.add(box((1.9,6,abs(i)*3+4),"matte",(i*8,0,-5-abs(i)*1.5)),stone)
    return finish(m,"viaduct")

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

def chain():
    m=Assembly()
    for i in range(12):
        obj=torus(1,.24,10,5,"gloss",(i*2.8,0,0),(pi/2*(i%2),0,0))
        from mathutils import Matrix
        obj.data.transform(Matrix.Diagonal((1.38,1,1,1)))
        m.add(obj,"#916147")
    return finish(m,"chain")

basalt=paint(escarpment(),lambda p,n,s,i:mix(hex_color("#150f2d"),hex_color("#63557a"),min(1,max(0,p.z+.15*n.z))))
export([basalt, sanctum(),terrace(),viaduct(),leviathan(),plate(),rib(),caldera(),chain()],
       sys.argv[sys.argv.index("--")+1])
