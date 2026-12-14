import cv2, numpy as np
def screen_mask(f, kind):
    hsv=cv2.cvtColor(f,cv2.COLOR_BGR2HSV); h,s,v=cv2.split(hsv)
    if kind=="score": m=((h>35)&(h<85)&(s>15)&(s<110)&(v>150))
    else: m=((s<45)&(v>185))
    m=m.astype(np.uint8)*255
    m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((25,25),np.uint8))
    m=cv2.morphologyEx(m,cv2.MORPH_OPEN,np.ones((9,9),np.uint8))
    return m
def quad(f, kind, hint=None):
    m=screen_mask(f,kind)
    cs,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    best=None;bs=-1
    for c in cs:
        a=cv2.contourArea(c)
        if a<20000: continue
        hull=cv2.convexHull(c); ha=cv2.contourArea(hull)
        rect=cv2.minAreaRect(hull); ra=rect[1][0]*rect[1][1]
        fill=ha/ra if ra else 0
        x,y,w,hh=cv2.boundingRect(c)
        if x<=2 or y<=2 or x+w>=f.shape[1]-2 or y+hh>=f.shape[0]-2: continue  # touches frame edge -> background
        score=a*fill
        if hint is not None:
            cx,cy=rect[0]; score/= (1+np.hypot(cx-hint[0],cy-hint[1])/200)
        if score>bs: bs=score;best=hull
    if best is None: return None
    # 4-corner fit
    for eps in np.linspace(0.01,0.1,30):
        ap=cv2.approxPolyDP(best,eps*cv2.arcLength(best,True),True)
        if len(ap)==4: break
    if len(ap)!=4:
        ap=cv2.boxPoints(cv2.minAreaRect(best)).reshape(-1,1,2)
    p=ap.reshape(4,2).astype(np.float32)
    s=p.sum(1); d=np.diff(p,axis=1).ravel()
    return np.array([p[np.argmin(s)],p[np.argmin(d)],p[np.argmax(s)],p[np.argmax(d)]],np.float32) # tl,tr,br,bl
