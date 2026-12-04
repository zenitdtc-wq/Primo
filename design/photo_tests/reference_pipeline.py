import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont
src=cv2.imread('/home/claude/pastry/orig.jpg')
W=560; h=int(src.shape[0]*W/src.shape[1]); img=cv2.resize(src,(W,h),interpolation=cv2.INTER_AREA).astype(np.float32)/255

def auto(im):
    out=im.copy()
    # gray-world white balance, half strength
    avg=out.reshape(-1,3).mean(0); g=avg.mean(); out=out*(1+0.5*(g/avg-1))
    lo=np.percentile(out,1,axis=(0,1)); hi=np.percentile(out,99.3,axis=(0,1))
    out=np.clip((out-lo)/(hi-lo),0,1)**0.88
    # vibrance
    hsv=cv2.cvtColor((out*255).astype(np.uint8),cv2.COLOR_BGR2HSV).astype(np.float32)
    s=hsv[...,1]/255; hsv[...,1]=np.clip(s+0.18*(1-s)*s*2,0,1)*255
    out=cv2.cvtColor(hsv.astype(np.uint8),cv2.COLOR_HSV2BGR).astype(np.float32)/255
    # clarity (unsharp on larger radius)
    bl=cv2.GaussianBlur(out,(0,0),6); out=np.clip(out+0.35*(out-bl),0,1)
    return out
def glans(im):
    out=auto(im)
    L=out.mean(2,keepdims=True)
    m=np.clip((L-0.5)/0.5,0,1)**1.5*0.5
    out=out+(1-out)*m
    out=np.clip(out*np.array([0.97,1.0,1.04]),0,1)
    bl=cv2.GaussianBlur(out,(0,0),1.0); out=np.clip(out+0.5*(out-bl),0,1)
    return out
def toon(im,mix=1.0):
    base=(auto(im)*255).astype(np.uint8)
    small=cv2.resize(base,None,fx=0.5,fy=0.5,interpolation=cv2.INTER_AREA)
    for _ in range(7): small=cv2.bilateralFilter(small,9,30,9)
    sm=cv2.resize(small,(base.shape[1],base.shape[0]),interpolation=cv2.INTER_LINEAR)
    Z=sm.reshape(-1,3).astype(np.float32)
    _,lab,cen=cv2.kmeans(Z,9,None,(cv2.TERM_CRITERIA_EPS+cv2.TERM_CRITERIA_MAX_ITER,12,1.0),2,cv2.KMEANS_PP_CENTERS)
    q=cen[lab.flatten()].reshape(sm.shape).astype(np.uint8)
    q=cv2.medianBlur(q,5)
    hsv=cv2.cvtColor(q,cv2.COLOR_BGR2HSV).astype(np.float32); hsv[...,1]=np.clip(hsv[...,1]*1.2,0,255); hsv[...,2]=np.clip(hsv[...,2]*1.06,0,255); q=cv2.cvtColor(hsv.astype(np.uint8),cv2.COLOR_HSV2BGR)
    g=cv2.cvtColor(sm,cv2.COLOR_BGR2GRAY); g=cv2.GaussianBlur(g,(0,0),2)
    ed=cv2.Canny(g,30,70); ed=cv2.dilate(ed,np.ones((2,2),np.uint8))
    n,lbl,st,_=cv2.connectedComponentsWithStats(ed,8); keep=np.zeros_like(ed)
    for i in range(1,n):
        if st[i,cv2.CC_STAT_AREA]>60: keep[lbl==i]=255
    ink=q.copy(); ink[keep>0]=(42,20,16)
    # highlight dabs: cartoon shine
    L=cv2.cvtColor(base,cv2.COLOR_BGR2GRAY); hi=(cv2.GaussianBlur(L,(0,0),3)>215).astype(np.uint8)*255
    ink[hi>0]=(235,245,255)
    out=ink.astype(np.float32)/255
    return np.clip(out*mix+auto(im)*(1-mix),0,1)
def studio(im):
    t=(toon(im,0.5)*255).astype(np.uint8)
    hsv=cv2.cvtColor((im*255).astype(np.uint8),cv2.COLOR_BGR2HSV)
    m=((hsv[...,1]>40)&(hsv[...,2]>60)).astype(np.uint8)*255
    m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((21,21),np.uint8)); m=cv2.morphologyEx(m,cv2.MORPH_OPEN,np.ones((11,11),np.uint8))
    cs,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE); c=max(cs,key=cv2.contourArea)
    mask=np.zeros(m.shape,np.uint8); cv2.drawContours(mask,[cv2.convexHull(c)],-1,255,-1)
    mask=cv2.erode(mask,np.ones((5,5),np.uint8))
    H,Wd=mask.shape; pad=40
    big=np.zeros((H+2*pad,Wd+2*pad,3),np.uint8); big[:]=(39,182,255)
    for y in range(24,H+2*pad,70):
        for x in range(24+(y//70%2)*35,Wd+2*pad,70): cv2.circle(big,(x,y),6,(28,152,232),-1)
    M=np.zeros((H+2*pad,Wd+2*pad),np.uint8); M[pad:pad+H,pad:pad+Wd]=mask
    T=np.zeros_like(big); T[pad:pad+H,pad:pad+Wd]=t
    rot=cv2.getRotationMatrix2D(((Wd+2*pad)/2,(H+2*pad)/2),-3,0.9)
    M=cv2.warpAffine(M,rot,(Wd+2*pad,H+2*pad)); T=cv2.warpAffine(T,rot,(Wd+2*pad,H+2*pad))
    sh=np.zeros_like(M); sh[14:,14:]=M[:-14,:-14]
    ring=cv2.dilate(M,np.ones((15,15),np.uint8))
    out=big.copy(); shr=np.zeros_like(M); shr[14:,14:]=ring[:-14,:-14]; out[shr>0]=(42,20,16)
    out[ring>0]=(255,255,255); out[(cv2.dilate(ring,np.ones((5,5),np.uint8))-ring)>0]=(42,20,16)
    out[M>0]=T[M>0]
    out=cv2.resize(out,(Wd,H),interpolation=cv2.INTER_AREA)
    return out.astype(np.float32)/255
panels=[('Origineel',img),('Auto',auto(img)),('Glans',glans(img)),('Toon-hybride 50%',toon(img,0.5)),('Toon 100%',toon(img,1.0)),('Primo-sticker',studio(img))]
tiles=[]
try: font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',26)
except: font=ImageFont.load_default()
for name,p in panels:
    rgb=cv2.cvtColor((np.clip(p,0,1)*255).astype(np.uint8),cv2.COLOR_BGR2RGB)
    im=Image.fromarray(rgb); canvas=Image.new('RGB',(W+20,h+70),(246,241,231)); canvas.paste(im,(10,60))
    d=ImageDraw.Draw(canvas); d.rectangle([10,60,10+W-1,60+h-1],outline=(16,20,42),width=3); d.text((12,16),name,fill=(16,20,42),font=font)
    tiles.append(canvas)
cols=3; tw,th=tiles[0].size
sheet=Image.new('RGB',(tw*cols,th*2),(246,241,231))
for i,t in enumerate(tiles): sheet.paste(t,((i%cols)*tw,(i//cols)*th))
sheet=sheet.resize((sheet.width*2//3,sheet.height*2//3),Image.LANCZOS)
sheet.save('/home/claude/pastry/primo_foto_vergelijking.jpg',quality=88)
for name,p in panels:
    cv2.imwrite('/home/claude/pastry/'+name.split()[0].lower().replace('-','_')+'.jpg',(np.clip(p,0,1)*255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,90])
print(sheet.size)
