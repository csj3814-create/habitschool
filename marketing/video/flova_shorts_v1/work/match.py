import cv2, numpy as np
sift=cv2.SIFT_create(4000)
def prep(src):
    g=cv2.cvtColor(src,cv2.COLOR_BGR2GRAY); return sift.detectAndCompute(g,None)
def match_H(kp1,d1,frame,roi=None):
    g=cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY)
    mask=None
    if roi is not None:
        mask=np.zeros_like(g); x0,y0,x1,y1=roi; mask[max(0,y0):y1,max(0,x0):x1]=255
    kp2,d2=sift.detectAndCompute(g,mask)
    if d2 is None or len(kp2)<10: return None,0
    m=cv2.BFMatcher().knnMatch(d1,d2,k=2)
    good=[a for a,b in (p for p in m if len(p)==2) if a.distance<0.75*b.distance]
    if len(good)<12: return None,len(good)
    s=np.float32([kp1[a.queryIdx].pt for a in good]); d=np.float32([kp2[a.trainIdx].pt for a in good])
    H,inl=cv2.findHomography(s,d,cv2.RANSAC,4.0)
    return H,int(inl.sum()) if inl is not None else 0
