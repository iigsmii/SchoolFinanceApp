import numpy as np, time, json
from sklearn.neural_network import MLPClassifier
F=260
X=np.fromfile('train.f32',dtype=np.float32).reshape(-1,F); y=np.fromfile('train.lab',dtype=np.uint8)
Xv=np.fromfile('val.f32',dtype=np.float32).reshape(-1,F); yv=np.fromfile('val.lab',dtype=np.uint8)
print(X.shape, np.bincount(y,minlength=25))
t=time.time()
clf=MLPClassifier(hidden_layer_sizes=(256,128),activation='relu',solver='adam',alpha=1e-4,batch_size=256,max_iter=60,early_stopping=True,validation_fraction=0.05,n_iter_no_change=5,verbose=False,random_state=1)
clf.fit(X,y)
print('time',time.time()-t,'iters',clf.n_iter_)
p=clf.predict(Xv); print('val acc',(p==yv).mean())
dig=yv<24
print('val digit-class acc',(p[dig]==yv[dig]).mean(),' other->digit FP rate',((p[~dig]<24)).mean())
# confusion for digits
from collections import Counter
c=Counter((int(a),int(b)) for a,b in zip(yv,p) if a!=b)
print(c.most_common(25))
import pickle; pickle.dump(clf,open('clf.pkl','wb'))
