# Laver public/js/pdf/rgb-fogra39.bin: 33 x 33 x 33 punkter fra Adobe RGB (1998) til CMYK (FOGRA39, relativ kolorimetrisk med sortpunkt),
# og derefter 256 tal, som giver grå i ren sort. Profilerne er fri og ligger i Ubuntu-pakkerne colord-data (CC0) og icc-profiles-free.
# Brug: python3 scripts/lav-farvetabel.py <mappe med profilerne>
import numpy as np,glob,sys
from PIL import Image,ImageCms
D=sys.argv[1]+'/';F=glob.glob(D+'**/FOGRA39L_coated.icc',recursive=True)[0];A=glob.glob(D+'**/compatibleWithAdobeRGB1998.icc',recursive=True)[0]
f=ImageCms.getOpenProfile(F);a=ImageCms.getOpenProfile(A)
BPC=ImageCms.Flags.BLACKPOINTCOMPENSATION|ImageCms.Flags.HIGHRESPRECALC
t=ImageCms.buildTransform(a,f,'RGB','CMYK',1,BPC)
N=33;g=np.round(np.linspace(0,255,N)).astype(np.uint8)
r=np.array([[x,y,z] for x in g for y in g for z in g],np.uint8)
im=Image.fromarray(r.reshape(1,-1,3),'RGB');o=np.asarray(ImageCms.applyTransform(im,t)).reshape(-1,4)
print('TAC',(o.sum(1).max()/2.55),'hvid',o[-1],'sort',o[0])
# K alene til grå: samme lyshed som sRGB-gråen, sort til 100 %
lab=ImageCms.createProfile('LAB');s=ImageCms.createProfile('sRGB')
def L(prof,mode,arr):
    tr=ImageCms.buildTransform(prof,lab,mode,'LAB',1,0);return np.asarray(ImageCms.applyTransform(Image.fromarray(arr,mode),tr))[0,:,0]/2.55
k=np.zeros((1,256,4),np.uint8);k[0,:,3]=np.arange(256);Lk=L(f,'CMYK',k)
sg=np.repeat(np.arange(256,dtype=np.uint8)[None,:,None],3,2);Ls=L(s,'RGB',sg)
Lk=np.minimum.accumulate(Lk.astype(float));print('K',Lk[0],Lk[255])
tgt=Lk[255]+Ls/100*(Lk[0]-Lk[255]);K=np.interp(-tgt,-Lk,np.arange(256));K[0]=255;K[255]=0
print([round(K[i]/2.55) for i in(0,64,128,192,255)])
open('public/js/pdf/rgb-fogra39.bin','wb').write(o.tobytes()+np.round(K).astype(np.uint8).tobytes())
for c in([255,0,0],[0,255,0],[0,0,255],[128,128,128],[0,0,0]):
    print(c,np.asarray(ImageCms.applyTransform(Image.new('RGB',(1,1),tuple(c)),ImageCms.buildTransform(s,f,'RGB','CMYK',1,BPC)))[0,0]/2.55)
