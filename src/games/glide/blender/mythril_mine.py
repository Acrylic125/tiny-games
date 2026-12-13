"""The abandoned foundry. Metres, Z up, pilot approaches along +Y."""
import os
import random
import sys
from math import cos, sin, pi, tau
import bmesh
from mathutils import Vector
sys.path.append(os.path.dirname(__file__))
from common import (reset, bevel, box, cylinder, torus, ico, tube, join, paint, from_bmesh,
                    hex_color, mix, export, smooth, bake_ao)
from moon_base import pad
from rift import Assembly, foundation, bridge, observatory, escarpment

rng = random.Random(118)
rand = rng.uniform
iron, brass, trim, wood = "#283049", "#ba6635", "#ffd485", "#90462a"
amber, aqua = "#ff9930", "#63fff9"
front = (pi/2, 0, 0)


def loft(rows, slot):
    bm = bmesh.new()
    prev = None
    for row in rows:
        ring = [bm.verts.new(v) for v in row]
        if prev:
            for j in range(len(row)):
                bm.faces.new((prev[j-1], prev[j], ring[j], ring[j-1]))
        else:
            bm.faces.new(ring[::-1])
        prev = ring
    bm.faces.new(prev)
    return from_bmesh(slot + "_mesh", bm, slot)


def mineral(x, y, z, h, r, lean, hue):
    # Doubled facet edges catch light along each prism. Terminations split off-axis.
    phase = rand(0, tau)
    lean_y = rand(-.22, .22) if lean else 0
    angles = [phase + (i + k)*tau/6 for i in range(6) for k in (0, .045)]
    profile = [(0, .79), (.24, 1), (.69, .89), (.72, .93), (.77, .91), (.96, .26), (1, .025)]
    rows = []
    for t, width in profile:
        rows.append([(x+h*t*lean+r*(width*cos(a)+max(t-.7, 0)*.5), y+h*t*lean_y+r*width*sin(a),
                      z+h*t+min(r,h*.16)*sin(a)*sin(pi*t)*.45) for a in angles])
    obj = loft(rows, "mineral")
    def shade(p, n, s, i):
        t = (p.z-z)/h
        col = mix(hex_color("#15113f"), hex_color(hue), t**2 if t>0 else 0)
        col = mix(col, hex_color("#defffe"), max(0, t-.88)*7)
        v = 1.8 if i%2 == 0 else .56 + .44*sin(n.x*9+n.y*5)
        return tuple(c*v for c in col)
    return paint(obj, shade)


def bloom(name, hue):
    parts = [mineral(0, 0, 0, 1, .13, 0, hue)]
    for i in range(13):
        a = tau*i/13
        h = rand(.18, .77)
        parts.append(mineral(.16*cos(a), .16*sin(a), 0, h, h*rand(.1,.2), .56*cos(a),
                             hue if i%4 else "#6e78ff"))
    return join(parts, name)


def rock(name, fang=False):
    # Offset beds and eroded vertical flutes, narrower pendant columns at the edges.
    parts = []
    for j in range(9):
        a = j*tau/8
        x,y = (0,0) if not j else (.62*cos(a), .62*sin(a))
        w = .88 if not j else rand(.21,.4)
        h = 1 if not j else rand(.25,.85)
        radii = [rand(.77,1.18) for i in range(11)]
        rows = []
        for k in range(13):
            t = k/12
            scale = (1-t**3)**.8+.012 if fang else (1-.35*t if k<12 else .31)
            scale *= rand(.89,1.09) * (.84 if k in (4, 9) else 1)
            rows.append([(x+w*scale*r*cos(i*tau/11), y+w*scale*r*sin(i*tau/11),
                          h*(t+.026*sin(i*6+k)+.05*cos(i*tau/11))) for i,r in enumerate(radii)])
        parts.append(loft(rows, "shale"))
    obj = join(parts, name)
    def shade(p,n,s,i):
        f = .38 + .24*sin(37*p.z+3*p.x) + .22*n.z + .11*sin(i*44)
        return mix(hex_color("#100f23"), hex_color("#7990ac" if not fang else "#b88b85"), f)
    paint(obj, shade)
    bake_ao(obj, .38, samples=12)
    return obj


def cart():
    m = Assembly()
    for z in (-2.25, 2.12):
        m.add(box((12.6,6.6,.48), "gloss", (0,0,z)), brass)
    m.add(box((11.6,5.8,4.3), loc=(0,0,0)), iron)
    for i in range(-2,3):
        x = i*2.27
        for sign in (-1,1):
            m.add(box((2.05,.3,3.7),loc=(x,sign*2.96,0)), wood if i%2 else brass)
            m.add(box((.24,.35,4.4),"gloss",(x-1,sign*3.15,0)),trim)
            for z in (-1.56,1.56):
                m.add(ico(.127,1,"gloss",(x-.98,sign*3.37,z)),iron)
    for sign in (-1,1):
        x = sign*3.97
        for y in (-2.64,2.64):
            m.add(cylinder(1.56,.86,24,"gloss",(x,y+.43,-3.61),front),iron)
            m.add(torus(1.23,.14,24,6,"gloss",(x,y-.45,-3.61),front),trim)
            m.add(cylinder(.51,1.24,10,"gloss",(x,y+.63,-3.61),front),brass)
        m.add(cylinder(.75,.51,16,"gloss",(x,-3,0),front),iron)
        m.add(cylinder(.49,.14,16,"glow",(x,-3.5,0),front),amber)
        for z in (-.19,.19):
            m.add(box((1.13,.12,.08),loc=(x,-3.7,z)),iron)
    for i in range(22):
        x,y=rand(-5,5),rand(-1.7,1.7)
        m.add(ico(1.23,1,loc=(x,y,2.16)),iron)
        m.parts.append(mineral(x,y,2,rand(1.4,3.4),.56,x*.05,aqua))
    return m.finish("cart")


# Local damage patterns must not change the placement of crystals elsewhere.
wear = random.Random(572)
rust = "#783c26"
tar = "#271f21"


def sleeper(m, start, end, w, depth, broken=False):
    """Hand-hewn timber with a split cross section and missing chunks at the end."""
    a,b = Vector(start),Vector(end)
    side=Vector((0,1,0)).cross((b-a).normalized()).normalized()
    rows=[]
    corners=[(-.45,-.5),(.43,-.5),(.5,-.34),(.46,.47),(-.37,.5),(-.5,.33),(-.5,-.34)]
    for t in [0,.23,.52,.81,1]:
        row=[]
        for j,(x,y) in enumerate(corners):
            length=t
            if broken and t==1:
                length-=wear.uniform(0,.19)
            v=a.lerp(b,length)+side*w*(x+wear.uniform(-.055,.055))
            v.y+=y*depth+wear.uniform(-.12,.12)
            row.append(v)
        rows.append(row)
    obj=loft(rows,"timber")
    # Edge wear and streaks of soot collect around the foot of each upright.
    c=hex_color(wear.choice(["#82503b","#663723","#946643","#553124"]))
    paint(obj,lambda p,n,s,i:mix(hex_color("#171417"),c,.28+.48*abs(n.y)+.2*sin(i*41)+.12*sin(p.z*.5)))
    m.parts.append(obj)
    if broken:
        for _ in range(6):
            v=b+side*wear.uniform(-w*.45,w*.45)
            v.y+=wear.uniform(-depth*.38,depth*.38)
            m.beam([v.lerp(a,.2),v+(b-a).normalized()*wear.uniform(.3,3.9)],lambda t,_:.32*(1-t)+.018,"#a5774c","timber")


def bent(variant):
    m=Assembly()
    for s in (-1,1):
        x=s*33
        for dx in (-1,1):
            sleeper(m,(x+dx+s*wear.uniform(-3,3),0,-49),(x+dx,0,23),2.15,3.5)
        for z in (-10,9,17,22):
            m.add(box((4.8,4,1.3),"gloss",(x,0,z),(0,wear.uniform(-.12,.12),0)),tar)
            for dx in (-1,1):
                m.add(ico(.32,1,"gloss",(x+dx,-2,z)),rust)
        sleeper(m,(x,-.8,5),(s*19,-1,23),2.4,2.4,variant==1 and s==1)
        for j in range(3):
            m.add(box((5.5,.4,1.3),"timber",(x,-2.2,-6+j*2.6),(0,wear.uniform(-.43,.43),0)),wood)
        # Broken roof boards hang at different angles from the remaining header.
        for j in range(wear.randint(2,5)):
            u=s*wear.uniform(14,29)
            sleeper(m,(u,1,29),(u+wear.uniform(-4,4),1,wear.uniform(13,23)),wear.uniform(.7,2.3),.9,True)
        if s == (-1 if variant==1 else 1) or variant==0:
            m.beam([(s*24,-2,23),(s*24,-2,16)],.12,tar)
            for z in (14,17):
                m.add(cylinder(1.18,.53,8,"gloss",(s*24,-2,z)),rust)
            m.add(cylinder(.78,2.7,8,"lamp",(s*24,-2,14.4)),amber)
            for dx in (-.64,.64):
                m.beam([(s*24+dx,-2.62,14),(s*24+dx,-2.62,17)],.11,tar)
        else:
            m.beam([(s*24,-2,23),(s*24,-2,19),(s*23,-2,18),(s*23,-2,16)],.17,tar)
    sleeper(m,(-38,0,23),(38,0,22),3.2,4)
    for s in (-1,1):
        sleeper(m,(38*s,0,29),(s*wear.uniform(-3,15),0,wear.uniform(21,26)),2.3,3,True)
    for y in (-2.4,2):
        sag=wear.uniform(5,10)
        pts=[(x,y,23-sag*(1-(x/31)**2)+sin(x*.24)) for x in range(-31,32,2)]
        m.beam(pts,.19,tar)
    return m.finish("bent_"+str(variant))


def ruin():
    """Remains of a service gallery, with splintered planks, an open handrail and collapsed bracing."""
    m=Assembly()
    for x in (-3,3):
        m.beam([(x,-17,-1),(x,17,-1)],.55,rust)
    for i in range(-8,9):
        if i in (4,5,-3): continue
        y=i*2
        sleeper(m,(5,y,0),(-wear.uniform(2,6),y,wear.uniform(-1.3,0)),.8,1.86,i%3==0)
        if i%4==0:
            m.beam([(-3,y,0),(-3.4,y+.3,4.5)],.19,rust)
    m.beam([(-3.4,-16,4.5),(-3.4,-8,4),(-3.7,-3,2),(-4,-1,-3)],.16,rust)
    m.beam([(-3.4,0,4.5),(-3.4,8,4),(-4,16,4.5)],.16,rust)
    for y in (-13,7):
        sleeper(m,(4,y,-14),(-3,y,0),1.1,1.2,True)
    return m.finish("ruin")


def trestle():
    m=Assembly()
    for y in (-2.6,2.6):
        for z,w in ((-5.45,.78),(-11,.48)):
            m.add(box((96,w,.6),"gloss",(0,y,z)), "#adb7cf")
        for i in range(-8,8):
            x=i*6
            m.beam([(x,y,-6),(x+3,y,-11),(x+6,y,-6)],.34,brass)
            m.add(box((1,8,.76),loc=(x,y*.03,-6.13)),wood)
            if i in (-5, 3): m.add(ico(.32,1,"lamp",(x,y*1.18,-10.9)),amber)
    return m.finish("trestle")


def winch():
    m=Assembly()
    for r,w,c in ((12,1.3,iron),(12.6,.27,trim),(11.3,.32,brass),(3,.6,brass)):
        m.add(torus(r,w,64,8,"gloss",rot=front),c)
    for j in range(32):
        a=j*tau/32
        m.add(box((2,2,1.15),"gloss",(13.4*cos(a),0,13.4*sin(a)),(0,-a,0)),brass)
        if j%4==0:
            m.beam([(0,0,0),(11*cos(a),0,11*sin(a))],.72,brass)
            m.add(ico(.44,1,"gloss",(12*cos(a),-1.3,12*sin(a))),rust)
    m.add(cylinder(2.64,7,16,"gloss",(0,4,0),front),iron)
    return m.finish("winch")


def sentinel():
    """Eight-sided gilded reliquary towers, with an exposed crystal suspended in the crown."""
    m=Assembly()
    m.shell([(22,-200),(23,-18),(16,-10),(15,32),(21,38),(21,42),(12,48),(10,58)],iron,segments=8)
    for r,z in ((21,-13),(17,-6),(16,27),(19,34),(23,40),(14,48),(11,55)):
        m.shell([(r-2,z-2),(r,z),(r,z+1),(r-2,z+1.5)],brass,"gloss",8)
        m.shell([(r,z),(r,z+.28)],trim,"gloss",8)
    for j in range(8):
        a=tau*j/8
        def loc(r,z):
            return (r*cos(a),r*sin(a),z)
        m.beam([loc(21,-195),loc(16,-7),loc(16,27),loc(22,40)],2.05,"#515068")
        m.beam([loc(18,-7),loc(18,25)],.38,amber,"glow")
        m.beam([loc(21,40),loc(15,54),loc(12,68),loc(7,86)],lambda t,_:2.35*(1-t)+.18,brass)
        m.beam([loc(17,54),loc(13,68),loc(7,86)],.24,trim)
        for k in range(4):
            b=a+(k+.5)*tau/32
            m.add(box((.6,1.25,4.5),"window",(18.7*cos(b),18.7*sin(b),37),(0,0,b)),amber)
        m.add(ico(1.1,1,"glow",loc(22,41)),amber)
    m.parts.append(mineral(0,0,54,37,6,0,aqua))
    return m.finish("sentinel")


def span():
    """Abandoned crossing. The arch survives, but the upper roadway has fallen in."""
    m = Assembly()
    old = random.Random(97)
    rand = old.uniform
    stones = ["#62637a", "#50495f", "#77738a", "#494961", "#747286"]
    bronze = "#ba8550"
    blue = "#39ebed"

    def block(x, y, z, w, depth, h, angle=0):
        obj = box((w,depth,h), "masonry", (x,y,z), (0,angle,0))
        for v in obj.data.vertices:
            v.co += Vector((rand(-.26,.26),rand(-.26,.26),rand(-.26,.26)))
        m.add(bevel(obj, min(.47,h*.13),1),old.choice(stones))

    # Wedge-shaped voussoirs follow the curve, with recessed mortar between them.
    for k in range(33):
        a=pi*(k+.5)/33
        w=pi/33
        rows=[]
        for r in (47+rand(-.6,.6), 59+rand(-.5,.5)):
            rows.append([(r*cos(a+b*w),y,r*sin(a+b*w)-5) for b,y in
                         [(-.48,-8),(-.48,8),(.48,8),(.48,-8)]])
        for row in rows:
            for i,(x,y,z) in enumerate(row):
                row[i]=(x, y+rand(-.8,.8), z)
        m.add(bevel(loft(rows,"masonry"),.3,1),old.choice(stones))
        if k%3 == 1:
            m.add(box((1.1,1.1,4.9),"gloss",(52*cos(a),-8.7,52*sin(a)-5),(0,pi/2-a,0)),bronze)
    for r,size,c in [(49,.84,"#363045"),(56,.55,bronze)]:
        m.beam([(r*cos(pi*i/56),-8.1,r*sin(pi*i/56)-5) for i in range(57)],size,c)
    for side in (-1,1):
        x=side*59
        for k in range(15):
            block(x,0,-143+10*k,25+rand(-1,2),28,10.3)
        for k in range(8):
            block(x,0,7+7*k,24,24,7.1)
        for z in (-18,1,36,57):
            block(x,0,z,30,32,3.4)
            m.add(box((29,31,1.1),"gloss",(x,0,z+2)),bronze)
        # The torn remains of a pair of shrine facades.
        for dx in (-8,8):
            m.add(cylinder(2.4,52,8,"masonry",(x+dx,-13,3)),"#9a90a0")
            for z in (4,33,49):
                m.add(cylinder(3.3,1.8,8,"gloss",(x+dx,-13,z)),bronze)
        m.add(box((11,2,33),"masonry",(x,-12,20)),"#232439")
        for r,c,s in ((6,bronze,"gloss"),(4.4,blue,"glow")):
            m.beam([(x,-14,27+r*1.7),(x+r,-14,27),(x,-14,27-r*1.7),
                    (x-r,-14,27),(x,-14,27+r*1.7)],.46,c,s)
        m.beam([(x,-14,30),(x,-14,8)],.42,blue,"glow")
        for i in range(5 if side<0 else 2):
            block(x+rand(-2,2),0,61+5*i,19-i*2,17,5.3,rand(-.06,.06))
        for i in range(8):
            block(x+side*(12+i*6),0,53+rand(-1,1),6.6,14,5)
        for i in range(3):
            block(side*(43-6*i),0,46+2*i,6,11,rand(8,15))
        for i in range(7):
            h=rand(4,21)
            m.parts.append(mineral(x+rand(-10,10),rand(-9,6),57,h,h*.15,rand(-.32,.32),aqua))
    # Split key stone and the last fragment of an astrolabe.
    for r,y,c,slot in [(8,-9,bronze,"gloss"),(6,-10,"#22223a","masonry"),(3.9,-11,blue,"glow")]:
        m.add(cylinder(r,2,4,slot,(0,y,49),front),c)
    for r in (11,13):
        m.beam([(r*cos(k*.066),-9,49+r*sin(k*.066)) for k in range(-8,58)],.43,bronze)
    # Hanging luminescent roots. Uneven groups, with long bare gaps above the lane.
    for start,end in [(-73,-48),(-42,-26),(19,31),(40,71)]:
        for i in range(14):
            x=rand(start,end)
            z=52 if abs(x)>46 else (51**2-x**2)**.5-5
            drop=rand(6,28) if abs(x)>46 else rand(3,13)
            path=[(x+sin(k*.63+i)*.62,-16 if abs(x)>46 else -9.5,z-k*drop/9) for k in range(10)]
            m.beam(path,lambda t,a:.32*(1-t)+.07,"#1f5252","masonry")
            if i%3==0:
                m.add(ico(.47,1,"glow",path[-1],scale=(1,1,1.6)),blue)
    return m.finish("span")


def carcass():
    """A single torn thorax. Local Y follows the descent from course metre 2090."""
    m=Assembly()
    rng=random.Random(872)
    rand=rng.uniform
    # The raised areas between the ribs swallow parts of the skeleton.
    def wall(a,d,offset=0):
        r=(36+2.3*sin(a*4+d*.09)+1.7*sin(a*7-d*.18)+1.5*cos(a*2+d*.32)
           +1.6*sin(a*13+d*.07)+offset)
        r+=max(0,22-d)*.84+max(0,d-266)*.43
        return Vector((sin(a)*r*1.08,d,cos(a)*r*.91))
    bm=bmesh.new()
    for i in range(143):
        d=2*i
        row=[]
        for j in range(84):
            a=tau*j/84
            row.append(bm.verts.new(wall(a,d,rand(-.59,.59))))
        if i:
            for j in range(84):
                bm.faces.new((prev[j-1],row[j-1],row[j],prev[j]))
        prev=row
    lining=from_bmesh("lining",bm,"flesh")
    def muscle(p,n,s,i):
        value=.42+.19*sin(p.y*.3+p.x*.4)+.12*sin(p.z*1.2+p.y*.21)+.19*sin(p.y*.15-p.z*.32)
        return mix(hex_color("#21091c"),hex_color("#ae263b"),value)
    m.parts.append(paint(lining,muscle))

    # No two bones share an arc. Some run beneath the lining, some break
    # outward and leave a jagged point. Leave gaps along both sides.
    for side,depths in [(-1,[31,47,64,91,113,128,156,191,210,232,252]),
                        (1,[45,61,78,103,138,151,169,182,206,244,263])]:
        for j,d in enumerate(depths):
            start=rand(.03,.91)
            end=rand(1.48,2.74)
            broken=j in (1,4,7,9)
            if broken: end=rand(1.05,1.87)
            skew=rand(-15,10)
            arc=[]
            for i in range(26):
                u=i/25
                a=side*(start+(end-start)*u)
                # Slip back beneath the tissue at each intact end.
                r=37.5-7.3*sin(pi*u)+2*sin(u*6+j)
                if broken: r-=10*u**4
                arc.append(Vector((r*sin(a)*1.09,d-11*sin(a*side)+skew*u,r*cos(a)*.94)))
            def rib(t,a):
                width=3.7-1.45*t+.3*cos(13*t)
                if broken and t>.81: width*=max(.025,(1-t)*5.26)
                return width*(1+.12*sin(2*a)+.04*sin(a*4+31*t))
            obj=tube(arc,rib,12,slot="ivory")
            def stain(p,n,s,i):
                exposure=max(0,min(1,(38-(p.x**2+p.z**2)**.5)/7))
                return mix(hex_color("#641223"),hex_color("#f6d4ad"),exposure*(.81+.12*sin(p.y*2+p.z*.51)))
            m.parts.append(paint(obj,stain))
            # Stringy tissue clings to the exposed flank, peeling off at the break.
            for k in range(4):
                idx=rng.randint(4,17)
                anchor=arc[idx]+Vector((-side*1.8,-1.5,0))
                dest=wall(side*rand(.95,2.45),d+rand(-14,12),1)
                pts=[anchor.lerp(dest,t/8)+Vector((0,0,-rand(1,2)*sin(pi*t/8))) for t in range(9)]
                m.beam(pts,lambda t,a:(.1+1.4*(2*t-1)**4)*(1+.1*sin(a*4)),"#a73543","flesh")
            if broken:
                for k in range(3):
                    pt=arc[-3]+Vector((rand(-1,1),rand(-1,1),0))
                    m.beam([pt,pt+Vector((.25,0,-3)),pt+Vector((.35,.12,-rand(4,10)))],
                           lambda t,a:.45*(1-t)+.04,"#7e1025","flesh")
    # Tangled vessels follow the folds and split into finer branches.
    for j in range(46):
        d=rand(13,242)
        a=rand(0,tau)
        drift=rand(-1,1)
        path=[wall(a+drift*t/20+.065*sin(t*.57),d+2*t,-.82) for t in range(21)]
        m.beam(path,lambda t,k:.9*(1-t)+.19,rng.choice(["#391127","#6f172c","#c4363b"]),"flesh")
        branch=[wall(a+drift*.5-.043*t,d+20+t*1.36,-.72) for t in range(12)]
        branch[0]=path[10]
        m.beam(branch,lambda t,k:.43*(1-t)+.07,"#48132a","flesh")
    return m.finish("carcass")


def gantry():
    """Lift pit with overhead guide tracks, braced columns and amber travel stops."""
    m=Assembly()
    for s in (-1,1):
        x=s*29
        for y in (-4,4):
            m.add(box((3,3,81),"gloss",(x,y,-11)),iron)
            m.add(box((.62,3.3,65),"gloss",(x,y,-9)),brass)
            m.add(box((68,1.6,2),"gloss",(0,y,24)),iron)
            m.add(box((64,1.7,.33),"gloss",(0,y,23.1)),trim)
        for j in range(-4,4):
            z=j*7
            if j*s != -1:
                m.beam([(x,-4,z),(x,4,z+3.5),(x,-4,z+7)],.58,brass)
            else:
                m.beam([(x,-4,z+7),(x-s*1.3,-2,z+1),(x-s*2.8,-3,z-4)],.46,rust)
            if j==0: m.add(box((.9,.42,1.6),"lamp",(x,-5.65,z)),"#f51c0b")
        m.add(box((5,12,4),"gloss",(x,0,25)),brass)
        m.beam([(x,0,16),(s*19,0,24)],1.15,brass)
    for j in range(-5,5):
        m.beam([(6*j,-4,25),(6*j+3,-4,29),(6*j+6,-4,25)],.48,trim)
    m.add(box((66,10,2),loc=(0,0,30)),iron)
    # An access ladder with failed rungs, and a broken length of chain.
    for x in (-32,-29):
        m.beam([(x,-6,24),(x,-6,0),(x-2,-8,-16)],.22,tar)
    for j in range(-6,10):
        if j in (-3, 1, 2, 7): continue
        dx=min(0,j*.3)
        m.beam([(-32+dx,-6+dx,j*2.4),(-29+dx,-6+dx,j*2.4+.18)],.19,rust)
    for j in range(15):
        m.add(torus(.69,.18,10,5,"gloss",(19+sin(j*.32),-5,23-j*1.13),
                    (pi/2,0,j*pi/2),(1,1.46,1)),rust)
    return m.finish("gantry")


def pulley():
    m=Assembly()
    m.add(box((16,10,2.1),"gloss",(0,0,0)),iron)
    for s in [-1,1]:
        x=5*s
        m.add(cylinder(2.1,7,20,"gloss",(x,3.5,-1.5),front),brass)
        for y in (-3.45,3.45):
            m.add(torus(2.1,.35,20,6,"gloss",(x,y,-1.5),front),trim)
        m.add(cylinder(.58,.4,12,"glow",(x,-3.6,-1.5),front),"#ff3913")
    for j in range(-3,4):
        m.add(box((.7,.3,1.8),"matte",(j*1.58,-5,0),(0,.45,0)),amber)
    return m.finish("pulley")


def splinter():
    parts=[mineral(0,0,0,1,.115,0,"#49ffe9")]
    for i in range(10):
        a=tau*i/10
        parts.append(mineral(.045*cos(a),.045*sin(a),.02,rand(.35,.75),rand(.035,.056),
                             .14*cos(a),"#60adff" if i%2 else "#2effe4"))
    return join(parts,"splinter")


def maw():
    """Hooked ivory teeth grow out of overlapping carapace plates, threaded by luminous nerves."""
    m=Assembly()
    for r,w,c in ((18,3.2,"#40152b"),(21,2.3,"#1c1024"),(15.4,.39,"#ff4826")):
        m.add(torus(r,w,100,10,"glow" if w<1 else "gloss",rot=front),c)
    for j in range(36):
        a=tau*j/36
        def pos(r,y,b=0):
            return (r*cos(a+b),y,r*sin(a+b))
        length=rand(4,10)
        m.add(ico(1,2,"gloss",pos(19,-2),(0,-a,0),(4.7,3,2.2)), "#502237" if j%2 else "#301a33")
        hook=rand(3.5,8.0) if j%5 else 9.5
        for side in (-1,1):
            pts=[pos(20-hook*t,-3-6*sin(t*pi)+side,.032*side+.03*t*t)
                 for t in (0,.15,.35,.55,.72,.87,1)]
            m.beam(pts,lambda t,_:1.16*(1-t**1.7)+.025,"#c98166" if side==1 else "#ecc8a4")
        m.beam([pos(20,-1),pos(23,-3),pos(24+length,-7,.12),pos(26+length,-12,.26)],
               lambda t,_:2.25*(1-t)+.04,"#541931")
        m.add(ico(.54,2,"glow",pos(19,-5.2)),"#ff4411")
        if j%3: continue
        phase=rand(0,6)
        pts=[pos(19+27*t,-1-12*t+4*sin(8*t+phase),.38*t+.19*sin(8*t+phase)*t)
             for t in [k/24 for k in range(25)]]
        for dy,w,c,slot in ((0,2.6,"#321126","gloss"),(-1.85,.19,"#ee2534","glow")):
            m.beam([(x,y+dy*(1-i/24),z) for i,(x,y,z) in enumerate(pts)],
                   lambda t,_:w*(1-t)**.75+.018,c,slot)
    return m.finish("maw")


def reliquary():
    m=Assembly()
    for r,w,c,slot in ((36,1,brass,"gloss"),(34,.24,aqua,"glow"),(39,.45,trim,"gloss")):
        m.add(torus(r,w,128,8,slot,rot=front),c)
    for j in range(48):
        a=tau*j/48
        m.add(box((5 if j%4 else 12,1.8,.65),"gloss",(37*cos(a),0,37*sin(a)),(0,-a,0)),trim)
        if j%4==0:
            m.add(ico(1.35,1,"glow",(37*cos(a),-1,37*sin(a))),amber)
    return m.finish("reliquary")


def heart():
    parts=[]
    for j in range(9):
        a=j*tau/8
        r=14 if not j else rand(2,5)
        h=33 if not j else rand(8,22)
        offset=0 if not j else rand(17,23)
        rows=[]
        for z,w in ((-1,.01),(-.48,.8),(-.12,1),(.42,.81),(1,.01)):
            rows.append([(offset*cos(a)+r*w*cos(k*tau/7),offset*sin(a)+r*w*sin(k*tau/7),
                          h*z+r*.32*w*sin(k*tau/7)) for k in range(7)])
        part=loft(rows,"mineral")
        def facet(p,n,s,i):
            col=mix(hex_color("#5125ad"),hex_color("#21ffe9"),p.z/h+.58)
            col=mix(col,hex_color("#ddffff"),max(0,abs(p.z/h)-.6)*2.4)
            return tuple(c*(.86+.56*sin(i*24)) for c in col)
        parts.append(paint(part,facet))
    return join(parts,"heart")


reset()
assets=[pad(),foundation(),rock("crag"),rock("fang",True),bloom("geode","#24ffe6"),
        bloom("amethyst","#ad74ff"),cart(),bent(0),bent(1),bent(2),ruin(),trestle(),
        winch(),sentinel(),span(),maw(),reliquary(),heart()]
assets.extend([bridge(),observatory(),escarpment(),splinter(),carcass(),gantry(),pulley()])
shard = mineral(0, 0, 0, 1, 1, 0, "#9787ff")
shard.name = "shard"
assets.append(shard)
export(assets,sys.argv[sys.argv.index("--")+1])
