import json, random, sys, os, math
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
random.seed(int(sys.argv[2]) if len(sys.argv)>2 else 1)
np.random.seed(int(sys.argv[2]) if len(sys.argv)>2 else 1)
N=int(sys.argv[1]); OUT=sys.argv[3] if len(sys.argv)>3 else 'data'; SPLIT=sys.argv[4] if len(sys.argv)>4 else 'train'
os.makedirs(OUT,exist_ok=True)
F=json.load(open('/tmp/fonts/fonts.json'))
fa=[ '/tmp/fonts/'+p for p in F['fa']]; lat=['/tmp/fonts/'+p for p in F['lat']]
lat+=['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf']
# split fonts by hash so validation fonts are unseen
def is_val(p): return (hash(os.path.basename(p))%100)<15
import zlib
def is_val(p): return (zlib.crc32(os.path.basename(p).encode())%100)<15
fa=[p for p in fa if is_val(p)==(SPLIT=='val')]; lat=[p for p in lat if is_val(p)==(SPLIT=='val')]
PER='۰۱۲۳۴۵۶۷۸۹'
# class ids: 0-9 persian digits, 10-19 latin digits, 20 ',', 21 '/', 22 ':', 23 '-', 24 other
WORDS=['مبلغ','تاریخ','زمان','شماره پیگیری','شماره مرجع','شماره ارجاع','شناسه پیگیری','کارت مبدا','کارت مقصد','ریال','تومان','کارمزد','بانک مقصد','شماره پایانه','شماره پذیرنده','رسید انتقال وجه','تراکنش موفق','ساعت','نام صاحب سپرده','شبا مقصد','شماره بازیابی','شماره سپرده مبدا','مدرسه','دبستان غیر دولتی','پیگیری','کد رهگیری','واریز','برداشت از کارت به شماره','تاریخ تراکنش','زمان تراکنش','شرح عملیات','بنام','القران نشر علوم قرآن و عترت','بانک صادرات ایران','انتقال وجه پایا','مبلغ (ریال)','شماره سند','مانده','پایانه','سریال','تایید','خرید','موفق','Rial','RRN','Terminal','Amount','Date','Time','Trace','Ref']
LETTERS='ابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهی آ'
def rnd_word():
    n=random.randint(2,9); return ''.join(random.choice(LETTERS) for _ in range(n))
def rnd_text():
    r=random.random()
    if r<0.6: return random.choice(WORDS)
    if r<0.85: return ' '.join(rnd_word() for _ in range(random.randint(1,3)))
    return ' '.join(random.choice(WORDS) for _ in range(2))
def rdigits(n): return ''.join(random.choice('0123456789') for _ in range(n))
def rand_value():
    t=random.random()
    if t<0.28:  # amount
        v=random.choice([random.randint(1,999),random.randint(1,99)*1000,random.randint(1,99)*1000000,random.randint(100000,999999999),random.randint(1000,99999999999)])
        s=f'{v:,}'
        if random.random()<0.15: s=str(v)
        return s
    if t<0.45: # date
        y=random.choice([1403,1404,1405,1406,1402,2026,2025,2024]); return f'{y}/{random.randint(1,12):02d}/{random.randint(1,30):02d}' if random.random()<0.8 else f'{random.randint(1,30):02d}/{random.randint(1,12):02d}/{y}' if random.random()<0.5 else f'{y}-{random.randint(1,12):02d}-{random.randint(1,30):02d}'
    if t<0.55: # time
        s=f'{random.randint(0,23):02d}:{random.randint(0,59):02d}'
        if random.random()<0.7: s+=f':{random.randint(0,59):02d}'
        return s
    if t<0.65: # date time
        return f'{random.randint(1403,1406)}/{random.randint(1,12):02d}/{random.randint(1,30):02d} {random.randint(0,23):02d}:{random.randint(0,59):02d}'+(f':{random.randint(0,59):02d}' if random.random()<0.5 else '')
    if t<0.72: # card
        return '-'.join(rdigits(4) for _ in range(4)) if random.random()<0.6 else ' '.join(rdigits(4) for _ in range(4))
    # tracking-like
    n=random.choice([4,5,6,6,7,8,9,10,11,12,12,12,13,14,15,16,18,19,20,22,24])
    s=rdigits(n)
    if random.random()<0.25: s='0'+s[1:]
    return s
def pick_font(pool):
    return random.choice(pool)
def load_font(path,size):
    return ImageFont.truetype(path,size)
def mk_colors():
    dark=random.random()<0.12
    bg=random.choice([random.randint(225,255)]*5+[random.randint(150,230)])
    fg=random.choice([random.randint(0,70)]*4+[random.randint(40,110)])
    if abs(bg-fg)<70: fg=max(0,bg-110)
    return (bg,fg,dark)
def render_line():
    H=random.choice([random.randint(22,40)]*3+[random.randint(30,48)]*3+[random.randint(48,64)])  # digit height px target at output scale
    persian=random.random()<0.78
    pool=fa if persian else lat
    if not pool: pool=fa or lat
    font_path=pick_font(pool)
    scale_up=random.choice([1,1,2,3])  # draw large then shrink
    size=int(H*scale_up/0.72) if True else 30
    try: font=load_font(font_path,max(8,size))
    except Exception: return None
    value=rand_value()
    chars=[]
    # persian conversion
    use_per=persian and font_path in fa
    if persian and font_path in lat: use_per=False
    def conv(ch):
        if ch.isdigit(): return (PER[int(ch)] if use_per else ch)
        return ch
    def cls(ch):
        if ch.isdigit(): return int(ch)+(0 if use_per else 10)
        return {',':20,'/':21,':':22,'-':23}.get(ch,24)
    # layout canvas
    spacing=random.choice([0,0,0,1,2])*scale_up
    pad=random.randint(8,30)*scale_up
    # measure value chars
    infos=[]; x=0
    for ch in value:
        g=conv(ch)
        if ch==',' and random.random()<0.25 and use_per: g='٬'
        adv=font.getlength(g)
        infos.append((ch,g,x,adv)); x+=adv+spacing
        if ch==' ': x+=0
    vw=x
    asc,desc=font.getmetrics()
    # label (other)
    label=None; lw=0; lfont=None
    mode=random.random()
    if mode<0.55:
        lfp=random.choice(fa) if fa else font_path
        lsize=int(size*random.uniform(0.75,1.1))
        try: lfont=load_font(lfp,lsize)
        except Exception: lfont=font
        label=rnd_text()
        lw=lfont.getlength(label)
    gap=random.randint(10,300)*scale_up
    W=int(pad*2+vw+(gap+lw if label else 0))
    Hc=int(asc+desc+pad*2)
    bg,fg,dark=mk_colors()
    img=Image.new('L',(W,Hc),bg)
    d=ImageDraw.Draw(img)
    base=pad+asc
    flip=random.random()<0.5  # value left / label right (RTL pages) or opposite
    vx=pad if (label is None or not flip) else pad
    if label is not None and not flip: vx=pad+lw+gap
    boxes=[]
    for ch,g,x0,adv in infos:
        if ch==' ': continue
        d.text((vx+x0,base),g,font=font,fill=fg,anchor='ls')
        bb=font.getbbox(g,anchor='ls')
        cx=vx+x0+(bb[0]+bb[2])/2; cy=base+(bb[1]+bb[3])/2
        boxes.append((cls(ch),cx,cy,max(adv,bb[2]-bb[0])/2))
    if label is not None:
        lx=pad+vw+gap if flip else pad
        try: d.text((lx+lw,base),label,font=lfont,fill=fg,anchor='rs',direction='rtl',language='fa')
        except Exception: d.text((lx,base),label,font=lfont,fill=fg,anchor='ls')
    # extra clutter rows above / below
    a=np.array(img)
    if random.random()<0.25:
        # underline / box border
        yy=int(base+desc+random.randint(2,8)*scale_up); a[yy:yy+max(1,scale_up),:]=fg
    # to output scale
    f=1.0/scale_up
    a=cv2.resize(a,(max(8,int(a.shape[1]*f)),max(8,int(a.shape[0]*f))),interpolation=random.choice([cv2.INTER_AREA,cv2.INTER_LINEAR,cv2.INTER_CUBIC]))
    boxes=[(c,cx*f,cy*f,hw*f) for c,cx,cy,hw in boxes]
    # low-res screenshot upscaled
    if random.random()<0.25:
        k=random.uniform(0.5,0.85); h0,w0=a.shape; a=cv2.resize(cv2.resize(a,(max(8,int(w0*k)),max(8,int(h0*k))),interpolation=cv2.INTER_AREA),(w0,h0),interpolation=cv2.INTER_CUBIC)
    # thermal / dot-matrix: re-render the line as a grid of round dots
    if random.random()<0.06:
        h0,w0=a.shape; dots=random.randint(11,18); fk=dots/ max(1,H)  # glyph height -> dot count
        sm=cv2.resize(a,(max(4,int(w0*fk)),max(4,int(h0*fk))),interpolation=cv2.INTER_AREA)
        thr=(int(sm.min())+int(sm.max()))//2
        on=sm<thr
        k=random.choice([2,3,4]); rad=k*random.uniform(0.5,0.62)
        canvas=np.full((on.shape[0]*k,on.shape[1]*k),int(a.max()),np.uint8)
        col=int(a.min())
        ys,xs=np.nonzero(on)
        for yy,xx in zip(ys,xs):
            cv2.circle(canvas,(int(xx*k+k/2),int(yy*k+k/2)),max(1,int(round(rad))),col,-1,cv2.LINE_AA)
        fx=canvas.shape[1]/w0; fy=canvas.shape[0]/h0
        boxes=[(c,cx*fx,cy*fy,hw*fx) for c,cx,cy,hw in boxes]
        a=canvas
    # illumination gradient
    if random.random()<0.5:
        h0,w0=a.shape; gx=np.linspace(0,1,w0)[None,:]; gy=np.linspace(0,1,h0)[:,None]
        ang=random.random(); grad=(gx*ang+gy*(1-ang)); a=np.clip(a.astype(np.float32)-grad*random.randint(10,70),0,255).astype(np.uint8)
    # rotation / shear
    M=np.eye(2,3,dtype=np.float32)
    if random.random()<0.5:
        th=math.radians(random.uniform(-3,3)); sh=random.uniform(-0.12,0.12) if random.random()<0.3 else 0
        h0,w0=a.shape; M=np.array([[math.cos(th),-math.sin(th)+sh,0],[math.sin(th),math.cos(th),0]],dtype=np.float32)
        c=np.array([w0/2,h0/2]); M[:,2]=c-M[:,:2]@c
        a=cv2.warpAffine(a,M,(w0,h0),borderMode=cv2.BORDER_REPLICATE,flags=cv2.INTER_LINEAR)
    boxes=[(c,*(M[:,:2]@np.array([cx,cy])+M[:,2]),hw) for c,cx,cy,hw in boxes]
    if random.random()<0.6:
        s=random.choice([0.4,0.6,0.8,1.0,1.3]); a=cv2.GaussianBlur(a,(0,0),s)
    if random.random()<0.5:
        a=np.clip(a.astype(np.float32)+np.random.normal(0,random.uniform(1,9),a.shape),0,255).astype(np.uint8)
    if random.random()<0.55:
        _,enc=cv2.imencode('.jpg',a,[cv2.IMWRITE_JPEG_QUALITY,random.randint(30,92)]); a=cv2.imdecode(enc,0)
    if dark: a=255-a
    # extra: place into bigger canvas with margins & neighbor clutter
    return a,[(int(c),float(cx),float(cy),float(hw)) for c,cx,cy,hw in boxes]
def render_other():
    # words only / shapes
    H=random.randint(20,60); fp=random.choice(fa or lat); font=load_font(fp,int(H/0.72))
    txt=' '.join(rnd_text() for _ in range(random.randint(1,3)))
    W=int(font.getlength(txt))+80; asc,desc=font.getmetrics(); Hc=asc+desc+40
    bg,fg,dark=mk_colors(); img=Image.new('L',(W,Hc),bg); d=ImageDraw.Draw(img)
    try: d.text((W-40,20+asc),txt,font=font,fill=fg,anchor='rs',direction='rtl',language='fa')
    except Exception: d.text((40,20+asc),txt,font=font,fill=fg,anchor='ls')
    a=np.array(img)
    if random.random()<0.5:
        for _ in range(random.randint(1,4)):
            t=random.choice(['c','r','l']); x=random.randint(0,W-1); y=random.randint(0,Hc-1); s=random.randint(8,40)
            if t=='c': cv2.circle(a,(x,y),s//2,int(fg),random.randint(1,4))
            elif t=='r': cv2.rectangle(a,(x,y),(min(W-1,x+s*2),min(Hc-1,y+s)),int(fg),random.randint(1,3))
            else: cv2.line(a,(x,y),(min(W-1,x+s*3),y+random.randint(-s,s)),int(fg),random.randint(1,3))
    if random.random()<0.5: a=cv2.GaussianBlur(a,(0,0),random.choice([0.5,0.8,1.0]))
    if random.random()<0.5:
        _,enc=cv2.imencode('.jpg',a,[cv2.IMWRITE_JPEG_QUALITY,random.randint(30,92)]); a=cv2.imdecode(enc,0)
    if dark: a=255-a
    return a,[]
meta=[]
i=0
while i<N:
    try:
        r=render_other() if random.random()<0.12 else render_line()
    except Exception as e:
        continue
    if r is None: continue
    a,boxes=r
    a=np.ascontiguousarray(a)
    a.tofile(f'{OUT}/{i}.gray')
    meta.append({'id':i,'w':int(a.shape[1]),'h':int(a.shape[0]),'boxes':boxes})
    i+=1
json.dump(meta,open(f'{OUT}/meta.json','w'))
print('done',i)
